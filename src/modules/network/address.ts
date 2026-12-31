import { isIPv4 } from "node:net";
import { addressLiteral } from "./input.js";

/**
 * Parse the address with Node's IP parser and normalize bytes before hashing. IPv4-mapped
 * IPv6 addresses must produce the same references as their IPv4 counterparts.
 */
export function packed(address: string): Buffer {
  if (!addressLiteral(address)) {
    throw new TypeError("invalid_network_address");
  }
  if (isIPv4(address)) {
    return Buffer.from(address.split(".").map(Number));
  }
  if (address.includes(".")) {
    const tail = address.lastIndexOf(":") + 1;
    const bytes = Buffer.from(address.slice(tail).split(".").map(Number));
    address =
      address.slice(0, tail) +
      bytes.readUInt16BE(0).toString(16) +
      ":" +
      bytes.readUInt16BE(2).toString(16);
  }

  const [head, tail] = address.split("::");
  const before = head ? head.split(":") : [];
  const after = tail ? tail.split(":") : [];
  const gap = Array<string>(8 - before.length - after.length).fill("0");
  const result = Buffer.alloc(16);
  [...before, ...gap, ...after].forEach((word, i) => {
    result.writeUInt16BE(Number.parseInt(word, 16), i * 2);
  });
  return result.subarray(0, 12).toString("hex") === "00000000000000000000ffff"
    ? result.subarray(12)
    : result;
}

/**
 * Apply a byte-level mask to normalized addresses. Proxy ranges and client addresses must
 * use the same representation even when their textual spellings differ.
 */
export function masked(address: Buffer, bits: number): Buffer {
  const result = Buffer.from(address);
  for (let i = 0; i < result.length; i++) {
    const keep = Math.min(8, Math.max(0, bits - i * 8));
    result[i] = result.readUInt8(i) & (0xff << (8 - keep));
  }
  return result;
}

/**
 * Treat a bare host as a full-length prefix. Reject zero or oversized
 * lengths and any CIDR with set host bits. Silently masking an incorrect
 * entry could cause the application to trust an unintended proxy range.
 */
export function parsePrefix(range: string) {
  const [host, length, ...rest] = range.split("/");
  if (!host) {
    throw new TypeError("invalid_proxy_prefix");
  }
  const network = packed(host);
  if (rest.length || (length !== undefined && !/^[1-9][0-9]{0,2}$/.test(length))) {
    throw new TypeError("invalid_proxy_prefix");
  }
  const bits = length === undefined ? network.length * 8 : Number(length);
  if (bits > network.length * 8 || !masked(network, bits).equals(network)) {
    throw new TypeError("invalid_proxy_prefix");
  }
  return { network, bits };
}

/**
 * Match a normalized peer against the configured proxy ranges. Validate every entry before
 * accepting a forwarded address from that peer.
 */
export function trusted(address: Buffer, ranges: readonly string[]): boolean {
  /*
   * Continue after a match so a malformed later subnet cannot be hidden by the order of the
   * trusted proxy configuration.
   */
  let matched = false;
  for (const range of ranges) {
    const { network, bits } = parsePrefix(range);
    if (address.length === network.length && network.equals(masked(address, bits))) {
      matched = true;
    }
  }
  return matched;
}
