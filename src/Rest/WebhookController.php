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
		return $this->flush_for( $req, 'webhook' );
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
