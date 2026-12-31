import { request } from "node:https";
import { isIP } from "node:net";
import { Readable } from "node:stream";

// Some local resolvers block trycloudflare.com. Resolve that host over HTTPS only
// after ENOTFOUND; keep the original hostname for normal TLS/SNI verification.
export async function tunnelFetch(url, options = {}) {
  try {
    return await fetch(url, options);
  } catch (error) {
    const host = new URL(url).hostname;
    if (
      error.cause?.code !== "ENOTFOUND" ||
      !/^[a-z0-9-]+\.trycloudflare\.com$/.test(host)
    )
      throw error;
    const dns = await fetch(
      `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(host)}&type=A`,
      {
        headers: { accept: "application/dns-json" },
        signal: AbortSignal.timeout(5000),
      },
    );
    const result = await dns.json();
    const address = result.Answer?.find(
      (answer) =>
        answer.type === 1 &&
        answer.name.replace(/\.$/, "") === host &&
        isIP(answer.data) === 4,
    )?.data;
    if (!address) throw error;
    return new Promise((resolve, reject) => {
      const req = request(
        url,
        {
          method: options.method ?? "GET",
          headers: options.headers,
          timeout: 5000,
          lookup: (_host, opts, callback) =>
            opts.all
              ? callback(null, [{ address, family: 4 }])
              : callback(null, address, 4),
        },
        (res) =>
          resolve(
            new Response(Readable.toWeb(res), {
              status: res.statusCode,
              headers: res.headers,
            }),
          ),
      );
      req.on("timeout", () =>
        req.destroy(new Error("Tunnel request timed out.")),
      );
      req.on("error", reject);
      if (options.body) req.write(options.body);
      req.end();
    });
  }
}
