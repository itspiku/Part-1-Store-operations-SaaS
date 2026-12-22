export const DEMO_EMAIL_DOMAIN = "demo.storeops.example";

export const demoAccounts = {
  owner: { email: `owner@${DEMO_EMAIL_DOMAIN}`, name: "Maya Owens" },
  manager: { email: `manager@${DEMO_EMAIL_DOMAIN}`, name: "Daniel Reyes" },
  support: { email: `support@${DEMO_EMAIL_DOMAIN}`, name: "Priya Nair" },
} as const;

export type DemoRole = keyof typeof demoAccounts;

export const isDemoEmail = (email: string) =>
  email.toLowerCase().endsWith(`@${DEMO_EMAIL_DOMAIN}`);
