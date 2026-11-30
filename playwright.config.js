// End-to-end tests run against wp-env (`pnpm run env:start`), on http://localhost:8888.
const { defineConfig } = require( '@playwright/test' );

module.exports = defineConfig( {
	testDir: './tests/e2e',
	timeout: 60000,
	retries: process.env.CI ? 1 : 0,
	reporter: process.env.CI ? 'github' : 'list',
	use: {
		baseURL: process.env.WP_BASE_URL || 'http://localhost:8888',
		storageState: '.auth/admin.json',
		trace: 'retain-on-failure',
	},
	globalSetup: require.resolve( './tests/e2e/global-setup.js' ),
} );
