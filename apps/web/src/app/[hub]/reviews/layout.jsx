import { titled } from "@/components/shell/page-names";

/** Only the browser title: the page is a client component, which can't export one. */
export const generateMetadata = titled("reviews");

export default function Layout({ children }) {
  return children;
}
