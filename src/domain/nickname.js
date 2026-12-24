// Normalise before checking length and comparing public names.
export function publicName(value) {
  if (typeof value !== 'string') return null;
  const name = value.normalize('NFKC').trim();
  return /^[\p{L}\p{N}ー々・_-]{1,12}$/u.test(name) ? name : null;
}
