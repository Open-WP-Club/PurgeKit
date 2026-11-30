import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom';
import * as api from '../api';
import App from '../App';

jest.mock( '../api' );
jest.mock( '../components/Wizard', () => ( { __esModule: true, default: () => <section aria-label="Welcome to PurgeKit">Welcome to PurgeKit</section> } ) );
jest.mock( '../components/Dashboard', () => ( { __esModule: true, default: () => <p>dashboard</p> } ) );
jest.mock( '../components/Inspector', () => ( { __esModule: true, default: () => <p>inspector</p> } ) );

const STATUS = { onboarded: true };

beforeEach( () => {
	window.location.hash = '';
} );
afterEach( () => jest.resetAllMocks() );

test( 'the tabs are not drawn before the status says whether first-run setup is due', async () => {
	let answer;
	api.getStatus.mockReturnValue( new Promise( ( resolve ) => { answer = resolve; } ) );
	render( <App /> );
	expect( screen.queryByRole( 'tab' ) ).not.toBeInTheDocument();
	answer( { onboarded: false } );
	expect( await screen.findByLabelText( 'Welcome to PurgeKit' ) ).toBeInTheDocument();
	expect( screen.queryByRole( 'tab' ) ).not.toBeInTheDocument(); // Never flashed.
} );

test( 'a site that finished setup gets the tabs', async () => {
	api.getStatus.mockResolvedValue( STATUS );
	render( <App /> );
	expect( await screen.findAllByRole( 'tab' ) ).not.toHaveLength( 0 );
	expect( screen.queryByLabelText( 'Welcome to PurgeKit' ) ).not.toBeInTheDocument();
} );

test( 'if the status cannot be read the tabs still appear', async () => {
	api.getStatus.mockRejectedValue( new Error( 'offline' ) );
	render( <App /> );
	expect( await screen.findAllByRole( 'tab' ) ).not.toHaveLength( 0 );
} );

test( 'choosing a tab with the keyboard keeps the focus on the tab list', async () => {
	api.getStatus.mockResolvedValue( STATUS );
	render( <App /> );
	const [ first ] = await screen.findAllByRole( 'tab' );
	first.focus();
	await userEvent.keyboard( '{ArrowRight}' );
	await waitFor( () => expect( screen.getByText( 'inspector' ) ).toBeInTheDocument() );
	expect( screen.getByRole( 'tab', { name: 'Inspector' } ) ).toHaveFocus();
	expect( window.location.hash ).toBe( '#inspector' );
} );

test( 'a link to another tab (changed address) still opens that tab', async () => {
	api.getStatus.mockResolvedValue( STATUS );
	render( <App /> );
	await screen.findAllByRole( 'tab' );
	await act( async () => {
		window.location.hash = 'inspector'; // jsdom fires hashchange by itself.
		await new Promise( ( r ) => setTimeout( r, 50 ) );
	} );
	expect( await screen.findByText( 'inspector' ) ).toBeInTheDocument();
	expect( screen.getByRole( 'tab', { name: 'Inspector' } ) ).toHaveAttribute( 'aria-selected', 'true' );
} );
