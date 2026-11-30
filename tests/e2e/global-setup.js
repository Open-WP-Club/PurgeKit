const { request } = require( '@playwright/test' );
const { RequestUtils } = require( '@wordpress/e2e-test-utils-playwright' );

/** Logs in once as the wp-env admin and saves the session for every test. */
module.exports = async ( config ) => {
	const { baseURL } = config.projects[ 0 ].use;
	const api = await request.newContext( { baseURL } );
	const utils = await RequestUtils.setup( { baseURL, user: { username: 'admin', password: 'password' }, storageStatePath: '.auth/admin.json' } );
	await utils.setupRest();
	await api.dispose();
};
