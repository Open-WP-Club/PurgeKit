<?php
namespace PurgeKit\Rest;

use PurgeKit\Core\HttpResponse;
use PurgeKit\Wp\AssetUsage;
use PurgeKit\Wp\CompareData;
use PurgeKit\Wp\ProbeTargets;

/** The Compare page: every layer side by side, and which pages of the site no cache answers. */
final class CompareController extends AbstractController {
	public function register(): void {
		register_rest_route(
			self::NS,
			'/compare',
			array(
				'methods'             => 'GET',
				'callback'            => array( $this, 'get' ),
				'permission_callback' => array( $this, 'can' ),
				'args'                => array(
					'days' => array(
						'type'    => 'integer',
						'default' => 30,
						'enum'    => array( 7, 30, 90 ),
					),
				),
			)
		);
		register_rest_route(
			self::NS,
			'/compare/probe/browser',
			array(
				'methods'             => 'POST',
				'callback'            => array( $this, 'browser' ),
				'permission_callback' => array( $this, 'can' ),
			)
		);
		register_rest_route(
			self::NS,
			'/compare/probe',
			array(
				'methods'             => 'POST',
				'callback'            => array( $this, 'probe' ),
				'permission_callback' => array( $this, 'can' ),
			)
		);
	}

	/**
	 * The pages as the visitor's own browser fetched them (the Compare page does that and sends what it saw). The server
	 * only explains the two responses; it never fetches anything for this.
	 */
	public function browser( \WP_REST_Request $req ): array|\WP_Error {
		$allowed = array_flip( ProbeTargets::urls() );
		$reports = array();
		foreach ( (array) $req->get_param( 'reports' ) as $report ) {
			$url = is_array( $report ) && isset( $report['url'] ) && is_string( $report['url'] ) ? $report['url'] : '';
			if ( ! isset( $allowed[ $url ] ) || empty( $report['first'] ) || empty( $report['second'] ) ) {
				continue;
			}
			$first  = $this->response( $report['first'] );
			$second = $this->response( $report['second'] );
			if ( $first && $second ) {
				$reports[] = array(
					'url'    => $url,
					'first'  => $first,
					'second' => $second,
				);
			}
		}
		if ( array() === $reports ) {
			return new \WP_Error( 'purgekit_no_pages', 'No page of this site was sent.', array( 'status' => 400 ) );
		}
		$this->services->probe->runFromBrowser( $reports, time() );
		return array(
			'probe'        => $this->services->probe->latest(),
			'assets'       => AssetUsage::rows( $this->services, $this->services->probe->latest() ),
			'probe_series' => $this->services->probe->series(),
		);
	}

	private function response( mixed $raw ): ?HttpResponse {
		if ( ! is_array( $raw ) || ! isset( $raw['status'] ) ) {
			return null;
		}
		$headers = array();
		foreach ( array_slice( is_array( $raw['headers'] ?? null ) ? $raw['headers'] : array(), 0, 80, true ) as $name => $value ) {
			if ( is_string( $name ) && is_scalar( $value ) ) {
				$headers[ strtolower( substr( $name, 0, 80 ) ) ] = substr( (string) $value, 0, 1000 );
			}
		}
		unset( $headers['set-cookie'] );
		$body = is_string( $raw['body'] ?? null ) ? substr( $raw['body'], 0, 200000 ) : '';
		return new HttpResponse( (int) $raw['status'], $body, $headers );
	}

	public function get( \WP_REST_Request $req ): array {
		$days = (int) $req['days'];
		return array(
			'days'          => $days,
			'layers'        => ( new CompareData( $this->services ) )->rows( $days ),
			'probe'         => $this->services->probe->latest(),
			'probe_series'  => $this->services->probe->series(),
			'probe_enabled' => $this->services->settings->siteProbe(),
			'probe_urls'    => ProbeTargets::urls(),
			'assets'        => AssetUsage::rows( $this->services, $this->services->probe->latest() ),
		);
	}

	/** Checks the pages now. Takes a while: every page is fetched twice, like a first and a second visitor. */
	public function probe(): array {
		$this->services->probe->run( ProbeTargets::urls(), time(), true );
		return array(
			'probe'        => $this->services->probe->latest(),
			'assets'       => AssetUsage::rows( $this->services, $this->services->probe->latest() ),
			'probe_series' => $this->services->probe->series(),
		);
	}
}
