export function imageReferenceSearchUrl(value: string) {
  const query = value.trim();
  if (!query || query.length > 160 || /[\u0000-\u001f\u007f]/.test(query)) return null;
  try { return 'https://www.google.com/search?tbm=isch&q=' + encodeURIComponent(query); } catch { return null; }
}
