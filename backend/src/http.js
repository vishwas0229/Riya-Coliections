export function check(condition, message = 'Invalid request', status = 400) {
  if (!condition) throw Object.assign(new Error(message), { status, expose: true });
}
export function number(value, min = 1, max = 2147483647) {
  check(/^\d+$/.test(String(value)) && Number(value) >= min && Number(value) <= max, 'Invalid number', 422);
  return Number(value);
}
export function field(value, max = 100, optional = false) {
  if (optional && (value == null || (typeof value === 'string' && !value.trim()))) return null;
  check(
    typeof value === 'string' && value.trim().length && value.length <= max && !/[<>\x00-\x08]/.test(value),
    'Invalid or missing field',
    422,
  );
  return value.trim();
}
export function email(value) {
  const address = field(value, 254).toLowerCase();
  check(/^[^\s@,;"]+@[^\s@,;"]+\.[^\s@,;"]+$/.test(address), 'Invalid email', 422);
  return address;
}
export function page(q) {
  const current_page = number(q.page || 1, 1, 1000000);
  const per_page = number(q.per_page || q.limit || 20, 1, 100);
  return {
    limit: ` LIMIT ${per_page} OFFSET ${(current_page - 1) * per_page}`,
    meta(total) {
      const total_pages = Math.ceil(total / per_page);
      return {
        total,
        total_pages,
        current_page,
        per_page,
        has_next: current_page < total_pages,
        has_prev: current_page > 1,
      };
    },
  };
}
export function ok(res, data = null, status = 200, pagination) {
  res.status(status).json({ success: true, message: 'Success', data, pagination, errors: null });
}
