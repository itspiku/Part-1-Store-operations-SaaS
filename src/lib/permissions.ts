export type Role = "owner" | "manager" | "support";

const grants = {
  "order:read": ["owner", "manager", "support"],
  "order:write": ["owner", "manager"],
  "customer:read": ["owner", "manager", "support"],
  "customer:write": ["owner", "manager"],
  "customer:note": ["owner", "manager", "support"],
  "invoice:read": ["owner", "manager", "support"],
  "refund:read": ["owner", "manager", "support"],
  "refund:request": ["owner", "manager", "support"],
  "refund:decide": ["owner", "manager"],
  // Request a refund after the store's refund window has closed.
  "refund:late": ["owner", "manager"],
  "audit:read": ["owner", "manager"],
  "staff:manage": ["owner", "manager"],
  // Download every order or customer at once.
  "data:export": ["owner", "manager"],
  "store:manage": ["owner"],
  "api:manage": ["owner"],
  "billing:manage": ["owner"],
} as const satisfies Record<string, readonly Role[]>;

export type Permission = keyof typeof grants;

export const permissions = Object.keys(grants) as Permission[];

export function can(role: Role, permission: Permission): boolean {
  return (grants[permission] as readonly Role[]).includes(role);
}

/** Roles that someone may invite, change or remove. Managers handle support staff only. */
export function manageableRoles(role: Role): Role[] {
  if (role === "owner") return ["owner", "manager", "support"];
  if (role === "manager") return ["support"];
  return [];
}
