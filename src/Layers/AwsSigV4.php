<?php
namespace PurgeKit\Layers;

/** AWS Signature Version 4 for a request with a body, enough for the CloudFront and similar JSON/XML APIs. */
final class AwsSigV4 {
	/**
	 * @param array<string,string> $headers Headers to sign, for example host and content-type; x-amz-date is added.
	 * @return array<string,string> The headers to send: the given ones plus x-amz-date and Authorization.
	 */
	public static function sign( string $method, string $path, string $query, array $headers, string $body, string $access_key, string $secret, string $region, string $service, int $time ): array {
		$amz_date = gmdate( 'Ymd\THis\Z', $time );
		$day      = gmdate( 'Ymd', $time );

		$lower = array();
		foreach ( $headers + array( 'x-amz-date' => $amz_date ) as $name => $value ) {
			$lower[ strtolower( $name ) ] = trim( preg_replace( '/\s+/', ' ', $value ) ?? $value );
		}
		ksort( $lower );
		$canonical_headers = '';
		foreach ( $lower as $name => $value ) {
			$canonical_headers .= $name . ':' . $value . "\n";
		}
		$signed    = implode( ';', array_keys( $lower ) );
		$canonical = implode( "\n", array( strtoupper( $method ), $path, $query, $canonical_headers, $signed, hash( 'sha256', $body ) ) );

		$scope   = "$day/$region/$service/aws4_request";
		$to_sign = implode( "\n", array( 'AWS4-HMAC-SHA256', $amz_date, $scope, hash( 'sha256', $canonical ) ) );

		$key = hash_hmac( 'sha256', 'aws4_request', hash_hmac( 'sha256', $service, hash_hmac( 'sha256', $region, hash_hmac( 'sha256', $day, 'AWS4' . $secret, true ), true ), true ), true );
		$sig = hash_hmac( 'sha256', $to_sign, $key );

		return $headers + array(
			'x-amz-date'    => $amz_date,
			'Authorization' => "AWS4-HMAC-SHA256 Credential=$access_key/$scope, SignedHeaders=$signed, Signature=$sig",
		);
	}
}
