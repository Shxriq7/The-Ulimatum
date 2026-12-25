import { Brand } from "@/components/brand/brand";

export default function PortalLayout({ children }: LayoutProps<"/portal">) {
  return <Brand>{children}</Brand>;
}
