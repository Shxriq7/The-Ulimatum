import type { MetadataRoute } from "next";

/** Lets people add the app to their phone's home screen with the brand icon. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "The Ultimatum",
    short_name: "Ultimatum",
    description: "Qualified B2B opportunities, not contact lists.",
    start_url: "/login",
    display: "standalone",
    background_color: "#2016cc",
    theme_color: "#2016cc",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
