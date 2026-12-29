// vinext's client RSC prefetch breaks links in the Worker bundle. Use native
// page loads, including deep links from travel polls and winning destinations.
export { usePathname, useSearchParams } from 'next/navigation';
const Link = 'a';
export default Link;

export function useRouter() {
  return {
    push: (href: string) => window.location.assign(href),
    replace: (href: string, _options?: { scroll?: boolean }) => window.location.replace(href),
  };
}
