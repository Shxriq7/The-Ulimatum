"use client";
import { currentDevice } from "@/lib/push-device";
import { forgetDevice, signOut } from "./actions";

/** Signing out also stops notifications here, so names don't keep appearing on a phone nobody is signed in on. */
export function SignOutButton() {
  const leave = async () => {
    try {
      const device = await currentDevice();
      if (device) {
        await device.unsubscribe();
        await forgetDevice(device.endpoint);
      }
    } catch { /* signing out matters more */ }
    await signOut();
  };
  return <form action={leave} className="sm:order-last"><button className="min-h-11 text-sm text-white/85 underline-offset-4 hover:underline">Sign out</button></form>;
}
