/**
 * The sign-in page lives at its own web address, apart from every company's. Browsers tie a
 * passkey to the address it was made on, so a company's page cannot ask for it.
 */
export const PASS_ORIGIN: string = import.meta.env.VITE_PASS_ORIGIN ?? "http://pass.localhost:5200";
