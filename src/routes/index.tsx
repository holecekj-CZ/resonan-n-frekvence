import { createFileRoute, redirect } from "@tanstack/react-router";

// The app has no overview page: it opens on the sensor connection, the first step of every test.
export const Route = createFileRoute("/")({
  beforeLoad: () => {
    throw redirect({ to: "/device" });
  },
});
