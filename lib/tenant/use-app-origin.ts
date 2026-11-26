"use client";

import { useEffect, useState } from "react";

import {
  getPlatformAppUrl,
  WORKSPACE_LOGIN_PARAM,
} from "@/lib/tenant/config";
import { isValidOrgSlug } from "@/lib/tenant/resolution";

/**
 * The origin the visitor is actually on (custom domain, Netlify address or
 * localhost). Server render uses the configured URL; after mount it switches
 * to window.location.origin, so links never send people to another host.
 */
export function useAppOrigin(): string {
  const [origin, setOrigin] = useState(() => getPlatformAppUrl());
  useEffect(() => {
    setOrigin(window.location.origin);
  }, []);
  return origin;
}

export function useAppHost(): string {
  return new URL(useAppOrigin()).host;
}

/** Login link for a workspace on the current host. */
export function useOrgLoginUrl(): (slug: string) => string {
  const origin = useAppOrigin();
  return (slug: string) => {
    const url = new URL("/login", origin);
    const normalized = slug.trim().toLowerCase();
    if (normalized && isValidOrgSlug(normalized)) {
      url.searchParams.set(WORKSPACE_LOGIN_PARAM, normalized);
    }
    return url.toString();
  };
}
