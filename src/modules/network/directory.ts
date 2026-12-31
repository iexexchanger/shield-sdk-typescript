import { validID } from "../../core/validation/values.js";
import { masked, packed, parsePrefix } from "./address.js";
import type { LocalNetworkReader, NetworkCategory } from "./types.js";

/**
 * Build a validated directory before replacing the active snapshot. Resolve the most
 * specific matching network first so overlapping ranges remain deterministic.
 */
export function networkDirectory(
  ranges: Iterable<{ prefix: string; category: NetworkCategory }>,
  version: string,
  validUntil: number,
): LocalNetworkReader {
  if (!validID(version) || !Number.isSafeInteger(validUntil) || validUntil <= Date.now() / 1000) {
    throw new TypeError("invalid_network_directory");
  }
  const index = new Map<number, Map<string, NetworkCategory>>();
  for (const row of ranges) {
    if (
      ![
        "datacenter",
        "mobile",
        "shared",
        "residential",
        "hosting",
        "proxy",
        "vpn",
        "corporate",
      ].includes(row.category)
    ) {
      throw new TypeError("invalid_network_directory");
    }
    const { network, bits } = parsePrefix(row.prefix);
    const entries = index.get(bits) ?? new Map<string, NetworkCategory>();
    const key = network.toString("hex");
    if (entries.has(key)) {
      throw new TypeError("duplicate_network_prefix");
    }
    entries.set(key, row.category);
    index.set(bits, entries);
  }
  if (!index.size) {
    throw new TypeError("empty_network_directory");
  }
  const masks = [...index.keys()].sort((a, b) => b - a);

  /**
   * Check expiry for every lookup because long-running workers may outlive
   * a directory revision. Search masks from longest to shortest and stop
   * at the first matching prefix of the requested address family.
   */
  return (origin) => {
    const now = Math.floor(Date.now() / 1000);
    if (now >= validUntil) {
      return { expired: true };
    }
    const address = packed(origin);
    for (const mask of masks) {
      if (mask > address.length * 8) {
        continue;
      }
      const category = index.get(mask)?.get(masked(address, mask).toString("hex"));
      if (category) {
        return { category, version, observed_at: now };
      }
    }
    return null;
  };
}
