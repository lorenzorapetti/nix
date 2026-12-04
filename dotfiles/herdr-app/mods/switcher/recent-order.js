// Recent order: the order spaces were last focused in, most recent first.
// Pure.
//
//   record(order, key, now) -> order
//   read(order, openSpaces)  -> key[]

/** @typedef {{ key: string, at: number }} Entry */

/** One space, told apart by its id and its machine. */
export const spaceKey = ({ id, machine }) => `${id}@${machine ?? ""}`;

/** @param {Entry[]} order @param {string} key @param {number} now @returns {Entry[]} */
export function record(order, key, now) {
  if (order.some((e) => e.key === key && e.at >= now)) return order;
  const rest = order.filter((e) => e.key !== key);
  const i = rest.findIndex((e) => e.at <= now);
  const at = i === -1 ? rest.length : i;
  return [...rest.slice(0, at), { key, at: now }, ...rest.slice(at)];
}

/** @param {Entry[]} order @param {{ id: string, machine: string | null }[]} openSpaces
 *  @returns {string[]} */
export function read(order, openSpaces) {
  const open = new Set(openSpaces.map(spaceKey));
  return order.map((e) => e.key).filter((key) => open.has(key));
}

/** The order file's text: a missing or corrupt file is an empty order.
 *  @param {string | null} text @returns {Entry[]} */
export function fromText(text) {
  if (text == null) return [];
  try {
    const data = JSON.parse(text);
    if (!Array.isArray(data)) return [];
    return data.filter((e) => typeof e?.key === "string" && typeof e.at === "number");
  } catch {
    return [];
  }
}

/** Closed spaces are pruned as the order is written.
 *  @param {Entry[]} order @param {{ id: string, machine: string | null }[]} openSpaces */
export function toText(order, openSpaces) {
  const open = new Set(openSpaces.map(spaceKey));
  return `${JSON.stringify(order.filter((e) => open.has(e.key)))}\n`;
}
