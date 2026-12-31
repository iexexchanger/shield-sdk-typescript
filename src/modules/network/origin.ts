import { packed, trusted } from "./address.js";

/**
 * Stop at the first untrusted hop when walking toward the original client. A direct peer
 * outside the proxy set cannot assert a forwarding chain.
 */
export function resolveOrigin(
  peer: string,
  forwardedFor: string | null,
  proxies: readonly string[],
): Buffer {
  const direct = packed(peer);
  if (!trusted(direct, proxies)) {
    return direct;
  }
  if (!forwardedFor || Buffer.byteLength(forwardedFor) > 1024 || /[\r\n\0]/.test(forwardedFor)) {
    throw new TypeError("invalid_forwarded_chain");
  }
  const chain = forwardedFor.split(",");
  if (chain.length > 16) {
    throw new TypeError("invalid_forwarded_chain");
  }
  for (const item of chain.reverse()) {
    const address = packed(item.replace(/^[ \t]+|[ \t]+$/g, ""));
    if (!trusted(address, proxies)) {
      return address;
    }
  }
  throw new TypeError("invalid_forwarded_chain");
}

/**
 * Obtain a routable client address from a server-observed connection. Private ranges and
 * infrastructure peers cannot serve as a shared identity for unrelated visitors.
 */
export function publicOrigin(
  peer: string,
  forwardedFor: string | null,
  trustedProxies: readonly string[],
): string | null {
  const address = resolveOrigin(peer, forwardedFor, trustedProxies);
  const reserved = [
    "0.0.0.0/8",
    "10.0.0.0/8",
    "100.64.0.0/10",
    "127.0.0.0/8",
    "169.254.0.0/16",
    "172.16.0.0/12",
    "192.0.0.0/24",
    "192.0.2.0/24",
    "192.88.99.0/24",
    "192.168.0.0/16",
    "198.18.0.0/15",
    "198.51.100.0/24",
    "203.0.113.0/24",
    "224.0.0.0/3",
    "2001::/23",
    "2001:db8::/32",
    "2002::/16",
    "3fff::/20",
  ];
  if ((address.length === 16 && !trusted(address, ["2000::/3"])) || trusted(address, reserved)) {
    return null;
  }
  if (address.length === 4) {
    return address.join(".");
  }
  /*
   * Use URL serialization to normalize equivalent IPv6 spellings before comparing addresses
   * collected by separate server components.
   */
  const words = address.toString("hex").match(/.{4}/g);
  if (!words) {
    throw new TypeError("invalid_network_address");
  }
  return new URL("http://[" + words.join(":") + "]").hostname.slice(1, -1);
}

/**
 * Check a normalized ASCII host at label boundaries before external mail routing. Partial
 * label matches cannot establish that a host belongs to a public domain.
 */
export function isPublicHostname(host: string): boolean {
  if (typeof host !== "string" || host.length > 253 || /[^A-Za-z0-9.-]/.test(host)) {
    return false;
  }
  const labels = host.toLowerCase().split(".");
  const last = labels.at(-1);
  if (
    !last ||
    labels.length < 2 ||
    /^[0-9]+$/.test(last) ||
    [
      "local",
      "localhost",
      "internal",
      "invalid",
      "example",
      "test",
      "onion",
      "arpa",
      "alt",
    ].includes(last)
  ) {
    return false;
  }
  return (
    labels.every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)) &&
    !["example.net", "example.com", "example.org"].includes(labels.slice(-2).join("."))
  );
}
