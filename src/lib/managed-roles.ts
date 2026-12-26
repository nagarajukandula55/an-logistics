export function canManageClientOperations(role: string) {
  return ["ADMIN", "STAFF", "DISPATCHER", "WAREHOUSE"].includes(role);
}
