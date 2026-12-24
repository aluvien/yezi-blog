import { ChironStyles } from "@/components/ChironStyles";
import type { Metadata } from "next";
import "./base.css";

export const metadata: Metadata = { robots: { index: false, follow: false } };

export default function AdminRootLayout({ children }: { children: React.ReactNode }) {
  return <><ChironStyles />{children}</>;
}
