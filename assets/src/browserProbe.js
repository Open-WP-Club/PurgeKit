/**
 * Fetches pages the way a visitor's browser does: anonymous, so no login cookie, and straight from the network, so the
 * browser's own cache cannot answer. Each page is requested twice, like the check the server makes. The server only
 * explains what came back. Cookies are not read (the browser hides them) and the body is cut short.
 */
const BODY_LIMIT = 200000;

const read = async ( url ) => {
	const res = await fetch( url, { credentials: 'omit', cache: 'no-store', redirect: 'follow' } );
	const headers = {};
	res.headers.forEach( ( value, name ) => {
		headers[ name ] = value;
	} );
	const text = await res.text();
	return { status: res.status, headers, body: text.slice( 0, BODY_LIMIT ) };
};

/** @return {Promise<{reports: Array, failed: number}>} A page the browser cannot read (another address, offline) is counted and left out. */
export async function checkInBrowser( urls ) {
	const reports = [];
	let failed = 0;
	for ( const url of urls ) {
		try {
			const first = await read( url );
			const second = await read( url );
			reports.push( { url, first, second } );
		} catch ( e ) {
			failed++;
		}
	}
	return { reports, failed };
}
