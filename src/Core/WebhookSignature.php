<?php
namespace PurgeKit\Core;

/** Signed deploy requests: HMAC-SHA256 of "timestamp.body" with the webhook key, valid for a few minutes. */
final class WebhookSignature {
	public const TOLERANCE = 300;

	public static function sign( string $key, int $timestamp, string $body ): string {
		return 'sha256=' . hash_hmac( 'sha256', $timestamp . '.' . $body, $key );
	}

	public static function valid( string $key, string $timestamp, string $body, string $signature, int $now ): bool {
		if ( '' === $key || '' === $signature || 1 !== preg_match( '/^\d{9,12}$/', $timestamp ) ) {
			return false;
		}
		if ( abs( $now - (int) $timestamp ) > self::TOLERANCE ) {
			return false;
		}
		return hash_equals( self::sign( $key, (int) $timestamp, $body ), $signature );
	}
}
