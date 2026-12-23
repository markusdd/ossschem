import { resolveAddr } from "./addr.js";
import type { ResolvedDtype, VerilatorNode, Width } from "./types.js";

function parseColonRange(range: string): Width {
  const match = /^(-?\d+):(-?\d+)$/.exec(range);
  if (match === null) {
    throw new Error(`invalid dtype range: ${JSON.stringify(range)}`);
  }
  return { msb: Number(match[1]), lsb: Number(match[2]), packed: true };
}

/** Scalar (no `range`) and `"0:0"` are both 1-bit. */
export function widthFromRange(range: string | undefined): Width {
  if (range === undefined || range.length === 0 || range === "0:0") {
    return { msb: 0, lsb: 0, packed: true };
  }
  return parseColonRange(range);
}

function parseDeclRange(declRange: string | undefined): Width | undefined {
  if (declRange === undefined) {
    return undefined;
  }
  const match = /^\[(-?\d+):(-?\d+)\]$/.exec(declRange);
  if (match === null) {
    return undefined;
  }
  return { msb: Number(match[1]), lsb: Number(match[2]), packed: false };
}

function asRangeString(node: VerilatorNode): string | undefined {
  return typeof node.range === "string" ? node.range : undefined;
}

export function resolveDtype(
  byAddr: Map<string, VerilatorNode>,
  addr: string | undefined,
  visited?: Set<string>,
): ResolvedDtype | undefined {
  const node = resolveAddr(byAddr, addr);
  if (node === undefined || addr === undefined || visited?.has(addr)) {
    return undefined;
  }

  if (node.type === "BASICDTYPE") {
    return {
      addr,
      kind: "basic",
      keyword: typeof node.keyword === "string" ? node.keyword : node.name,
      width: widthFromRange(asRangeString(node)),
    };
  }

  // Follow a single element/alias chain, guarding against cyclic dump pointers.
  let element: ResolvedDtype | undefined;
  if (["REFDTYPE", "PACKARRAYDTYPE", "UNPACKARRAYDTYPE"].includes(node.type) &&
      typeof node.refDTypep === "string") {
    element = resolveDtype(byAddr, node.refDTypep, (visited ?? new Set<string>()).add(addr));
  }
  if (node.type === "REFDTYPE" && element) {
    return { ...element, addr };
  }

  if (node.type === "PACKARRAYDTYPE") {
    const range = parseDeclRange(typeof node.declRange === "string" ? node.declRange : undefined);
    if (range && element) {
      const count = Math.abs(range.msb - range.lsb) + 1;
      const bits = Math.abs(element.width.msb - element.width.lsb) + 1;
      return { addr, kind: "basic", width: { msb: count * bits - 1, lsb: 0, packed: true } };
    }
  }

  if (node.type === "UNPACKARRAYDTYPE") {
    const declRange = typeof node.declRange === "string" ? node.declRange : undefined;
    return {
      addr,
      kind: "unpackArray",
      keyword: element?.keyword,
      width: element?.width ?? { msb: 0, lsb: 0, packed: true },
      unpacked: parseDeclRange(declRange),
    };
  }

  return {
    addr,
    kind: "unknown",
    keyword: node.type,
    width: widthFromRange(asRangeString(node)),
  };
}
