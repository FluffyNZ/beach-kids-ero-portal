import type { MetadataRoute } from "next";

// Lets staff add Earlydesk to their phone's home screen, where it opens
// full-screen like an app. Nothing about the centre is in this file — only
// the name, colours and icon — and signing in is still required.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Earlydesk",
    short_name: "Earlydesk",
    description: "Your centre's people, planning and everyday admin, together.",
    // Everyone starts here; a kaiako login is taken on to its own pages.
    start_url: "/dashboard",
    scope: "/",
    display: "standalone",
    background_color: "#FAF8F5",
    theme_color: "#FAF8F5",
    icons: [
      { src: "/brand/earlydesk-app-icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/brand/earlydesk-app-icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/brand/earlydesk-app-icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
