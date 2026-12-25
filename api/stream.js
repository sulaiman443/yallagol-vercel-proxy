export default async function handler(req, res) {
  const raw = req.query?.url;
  if (!raw) {
    return res.status(400).send("Missing url parameter");
  }

  let targetUrl;
  try {
    targetUrl = new URL(String(raw));
  } catch {
    return res.status(400).send("Invalid url");
  }

  const allowedHosts = new Set(["edge02.cdn.omxx.net"]);
  if (!allowedHosts.has(targetUrl.hostname)) {
    return res.status(403).send("Host not allowed");
  }

  try {
    const upstream = await fetch(targetUrl.toString(), {
      headers: {
        "User-Agent": "Mozilla/5.0",
        "Referer": "http://edge02.cdn.omxx.net/"
      }
    });

    const contentType = upstream.headers.get("content-type") || "";
    const isPlaylist =
      targetUrl.pathname.endsWith(".m3u8") ||
      contentType.includes("mpegurl") ||
      contentType.includes("x-mpegurl");

    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Cache-Control", "no-store");

    if (!isPlaylist) {
      res.status(upstream.status);
      res.setHeader("Content-Type", contentType || "video/mp2t");
      const buf = Buffer.from(await upstream.arrayBuffer());
      return res.send(buf);
    }

    const proto = req.headers["x-forwarded-proto"] || "https";
    const host = req.headers["x-forwarded-host"] || req.headers.host;
    const proxyBase = `${proto}://${host}/api/stream`;

    const text = await upstream.text();
    const rewritten = text
      .split("\n")
      .map((line) => {
        const trimmed = line.trim();
        if (!trimmed) return line;

        if (trimmed.startsWith("#")) {
          return line.replace(/URI="([^"]+)"/g, (_, uri) => {
            const abs = new URL(uri, targetUrl).toString();
            return `URI="${proxyBase}?url=${encodeURIComponent(abs)}"`;
          });
        }

        const abs = new URL(trimmed, targetUrl).toString();
        return `${proxyBase}?url=${encodeURIComponent(abs)}`;
      })
      .join("\n");

    res.status(upstream.status);
    res.setHeader("Content-Type", "application/vnd.apple.mpegurl; charset=utf-8");
    return res.send(rewritten);
  } catch {
    return res.status(502).send("Upstream fetch failed");
  }
}
