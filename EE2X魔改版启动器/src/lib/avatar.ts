export function getAvatarUrl(src: string) {
  if (src && /^https?:\/\//i.test(src)) return src;
  if (src && src.startsWith("/avatars/")) return `http://115.231.35.105:3101${src}`;
  return src || "";
}
