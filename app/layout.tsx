import type { Metadata } from "next";
import "./globals.css";
import { ServiceWorkerRegister } from "@/components/offline/service-worker-register";

export const metadata: Metadata = {
  title: "ANAS OS",
  description: "Private personal and professional operating system",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>
        <ServiceWorkerRegister />
        {children}
      </body>
    </html>
  );
}
