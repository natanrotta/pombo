export const ROUTE_PATHS = {
  signIn: "/sign-in",
  register: "/register",
  forgotPassword: "/forgot-password",
  resetPassword: "/reset-password",
  verifyEmail: "/verify-email",

  devices: "/devices",
  deviceDetail: "/devices/:id",
  inbox: "/inbox",
  templates: "/templates",
  api: "/api",
  settings: "/settings",

  /** Where Instagram's login comes back to, in its own window
   *  (`INSTAGRAM_LOGIN_CALLBACK_PATH`). */
  instagramLoginCallback: "/oauth/instagram",

  notFound: "/404",

  /** DEV-only design-system gallery — never mounted in a production build. */
  styleguide: "/dev/styleguide",
} as const;
