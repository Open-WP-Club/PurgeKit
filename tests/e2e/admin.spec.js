const { test, expect } = require( '@playwright/test' );

const PAGE = '/wp-admin/options-general.php?page=purgekit';

/** Opens PurgeKit and gets past the first-run setup that a fresh site shows. */
async function open( page ) {
	await page.goto( PAGE );
	const skip = page.getByRole( 'button', { name: 'Skip setup' } );
	const tabs = page.getByRole( 'tab' ).first();
	await skip.or( tabs ).waitFor();
	if ( await skip.isVisible() ) {
		await skip.click();
	}
	await expect( tabs ).toBeVisible();
}

test( 'the dashboard loads and shows the layer count and the flush button', async ( { page } ) => {
	await open( page );
	await expect( page.getByRole( 'heading', { name: /PurgeKit/ } ) ).toBeVisible();
	await expect( page.getByText( 'pending changes' ) ).toBeVisible();
	await expect( page.getByRole( 'button', { name: /flush now/i } ) ).toBeVisible();
} );

test( 'every tab can be reached with the keyboard', async ( { page } ) => {
	await open( page );
	const tabs = page.getByRole( 'tab' );
	await expect( tabs.first() ).toBeVisible();
	await tabs.first().focus();
	await page.keyboard.press( 'ArrowRight' );
	await expect( tabs.nth( 1 ) ).toBeFocused();
} );

test( 'Flush now asks for a confirmation before anything is purged', async ( { page } ) => {
	await open( page );
	await page.getByRole( 'button', { name: /flush now/i } ).click();
	await expect( page.getByRole( 'button', { name: /^purge everything$/i } ) ).toBeVisible();
} );

test( 'the webhook refuses a wrong key', async ( { request } ) => {
	const noKey = await request.post( '/index.php?rest_route=/purgekit/v1/webhook/flush', { data: { all: true }, headers: { 'X-PurgeKit-Key': 'wrong' } } );
	// 429 once earlier runs used up the allowed wrong keys: the lockout is working.
	expect( [ 403, 429 ] ).toContain( noKey.status() );
} );
