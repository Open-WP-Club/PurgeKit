<?php
namespace PurgeKit\Rest;

use PurgeKit\Core\AttemptLimiter;
use PurgeKit\Core\WebhookSignature;

/**
 * The deploy webhook. Authenticated with the key in X-PurgeKit-Key, or with an HMAC signature
 * (X-PurgeKit-Timestamp + X-PurgeKit-Signature) that cannot be replayed. Repeated wrong keys lock the caller out.
 * A request must say what to purge: a list of URLs, or "all": true.
 */
final class WebhookController extends AbstractController {
	private const MAX_URLS = 500;

	public function register(): void {
		register_rest_route(
			self::NS,
			'/webhook/flush',
			array(
				'methods'             => 'POST',
				'callback'            => array( $this, 'flush' ),
				'permission_callback' => array( $this, 'authorised' ),
			)
		);
	}

	public function flush( \WP_REST_Request $req ): \WP_REST_Response|\WP_Error {
		$urls = array_values( array_filter( (array) $req->get_param( 'urls' ), 'is_string' ) );
		// A deploy script with a typo should not empty the whole cache; legacy callers can opt back in with the filter.
		if ( array() === $urls && true !== $req->get_param( 'all' ) && ! apply_filters( 'purgekit_webhook_allow_empty', false ) ) {
			return new \WP_Error( 'purgekit_scope_required', 'Send "urls" (a list of addresses) or "all": true.', array( 'status' => 400 ) );
		}
		if ( count( $urls ) > self::MAX_URLS ) {
			return new \WP_Error( 'purgekit_too_many_urls', sprintf( 'Send at most %d URLs, or "all": true.', self::MAX_URLS ), array( 'status' => 413 ) );
		}
		// URLs that are all on other sites would purge nothing and still report success.
		if ( array() !== $urls && true !== $req->get_param( 'all' ) && array() === $this->own_urls( $urls ) ) {
			return new \WP_Error( 'purgekit_foreign_urls', 'None of the URLs belong to this site.', array( 'status' => 400 ) );
		}
		return $this->flush_for( $req, 'webhook' );
	}

	/** @return string[] The http(s) URLs that are on this site's host. */
	private function own_urls( array $urls ): array {
		$host = strtolower( (string) wp_parse_url( home_url(), PHP_URL_HOST ) );
		return array_values(
			array_filter(
				$urls,
				static function ( string $url ) use ( $host ): bool {
					$p = wp_parse_url( $url );
					return is_array( $p ) && in_array( strtolower( $p['scheme'] ?? '' ), array( 'http', 'https' ), true ) && strtolower( $p['host'] ?? '' ) === $host;
				}
			)
		);
	}

	public function authorised( \WP_REST_Request $req ): bool|\WP_Error {
		$limiter = new AttemptLimiter( $this->services->store );
		$caller  = isset( $_SERVER['REMOTE_ADDR'] ) ? sanitize_text_field( wp_unslash( (string) $_SERVER['REMOTE_ADDR'] ) ) : '';
		$now     = time();
		if ( $limiter->locked( $caller, $now ) ) {
			return new \WP_Error( 'purgekit_locked', 'Too many wrong keys. Try again later.', array( 'status' => 429 ) );
		}
		$expected = (string) $this->services->secrets->get( 'WEBHOOK_KEY' );
		if ( '' !== $expected && $this->proves_key( $req, $expected, $now ) ) {
			$limiter->clear( $caller, $now );
			return true;
		}
		$limiter->fail( $caller, $now );
		return new \WP_Error( 'purgekit_forbidden', 'Invalid key.', array( 'status' => 403 ) );
	}

	private function proves_key( \WP_REST_Request $req, string $key, int $now ): bool {
		$signature = (string) $req->get_header( 'x-purgekit-signature' );
		if ( '' !== $signature ) {
			$stamp = (string) $req->get_header( 'x-purgekit-timestamp' );
			if ( ! WebhookSignature::valid( $key, $stamp, $req->get_body(), $signature, $now ) ) {
				return false;
			}
			// A signed request is good once: remember it until it is too old to be accepted anyway.
			$seen = 'purgekit_sig_' . substr( hash( 'sha256', $signature ), 0, 32 );
			if ( false !== get_transient( $seen ) ) {
				return false;
			}
			set_transient( $seen, 1, WebhookSignature::TOLERANCE * 2 );
			return true;
		}
		return hash_equals( $key, (string) $req->get_header( 'x-purgekit-key' ) );
	}
}
