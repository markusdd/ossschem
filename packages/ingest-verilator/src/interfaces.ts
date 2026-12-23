import type { VerilatorDump } from "./parse.js";
import { asNodes, child } from "./stmts.js";
import type { VerilatorNode } from "./types.js";
import { walkNodes } from "./walk.js";

function resolve(dump: VerilatorDump, ptr: unknown) {
  return typeof ptr === "string" ? dump.resolve(ptr) : undefined;
}

// Formal interface ports have no direction of their own. Each signal takes
// its direction from the selected modport, even when the port is forwarded.
function modportMembers(dump: VerilatorDump, dtype: VerilatorNode): VerilatorNode[] {
  const modport = resolve(dump, dtype.modportp);
  const result: VerilatorNode[] = [];
  for (const ref of asNodes(modport?.varsp)) {
    if (ref.type !== "MODPORTVARREF" || (ref.direction !== "INPUT" && ref.direction !== "OUTPUT")) continue;
    const signal = resolve(dump, ref.varp);
    if (signal?.type === "VAR") {
      result.push({ ...signal, direction: ref.direction });
    }
  }
  return result;
}

/** Present interface signals as ordinary dotted names to both structural
 * ingest and expression lowering. Leave the original indexed dump intact. */
export function expandInterfaces(dump: VerilatorDump, ast: VerilatorNode): VerilatorNode {
  const statements = asNodes(ast.stmtsp);
  if (!statements.some(s => s.varType === "IFACEREF")) return ast;

  const signals = new Map<string, string>();
  const expanded = statements.flatMap(stmt => {
    if (stmt.type !== "VAR" || stmt.varType !== "IFACEREF") return [stmt];
    const dtype = resolve(dump, stmt.dtypep);
    if (dtype?.type !== "IFACEREFDTYPE") return [];
    const cell = resolve(dump, dtype.cellp);
    let members: VerilatorNode[];
    if (cell?.type === "CELL") {
      // A local interface's own ports (e.g. bus(.clk(clock))) refer to
      // enclosing nets. Never turn them into new ports on this module.
      for (const pin of asNodes(cell.pinsp)) {
        const expr = child(pin, "exprp");
        if (expr?.type === "VARREF" && expr.name) signals.set(`${stmt.name}.${pin.name}`, expr.name);
      }
      const iface = resolve(dump, cell.modp);
      members = asNodes(iface?.stmtsp).filter(v => v.type === "VAR" &&
        v.direction === "NONE" && (v.varType === "VAR" || v.varType === "WIRE"));
    } else {
      members = modportMembers(dump, dtype);
    }
    return members.map(member => {
      const name = `${stmt.name}.${member.name}`;
      signals.set(name, name);
      return { ...member, name, loc: stmt.loc };
    });
  });
  if (!signals.size) return ast;

  const stmtsp = structuredClone(expanded);
  walkNodes(stmtsp, node => {
    if (node.type === "VARXREF") {
      const name = signals.get(`${node.dotted}.${node.name}`);
      if (name !== undefined) {
        node.type = "VARREF";
        node.name = name;
      }
    }
    if (node.type !== "CELL") return;
    node.pinsp = asNodes(node.pinsp).flatMap(pin => {
      const formal = resolve(dump, pin.modVarp);
      const actual = child(pin, "exprp");
      if (formal?.varType !== "IFACEREF" || actual?.type !== "VARREF") return [pin];
      // .rx(bus) binds rx.data to bus.data, using only the child's view.
      const dtype = resolve(dump, formal.dtypep);
      if (dtype?.type !== "IFACEREFDTYPE") return [pin];
      return modportMembers(dump, dtype).flatMap(member => {
        const name = signals.get(`${actual.name}.${member.name}`);
        if (name === undefined) return [];
        return [{ ...pin, name: `${pin.name}.${member.name}`, exprp: [{ ...actual, name }] }];
      });
    });
  });
  return { ...ast, stmtsp };
}
