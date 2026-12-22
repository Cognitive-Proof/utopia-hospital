// FAKES, for development and tests only. lib/config.ts refuses them in production and anywhere but localhost, and the
// Docker image leaves this folder out.
export * from './login'
export * from './verifier'
export * from './wallet'
