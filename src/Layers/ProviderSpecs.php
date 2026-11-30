<?php
namespace PurgeKit\Layers;

/**
 * Declarative descriptions of HTTP-purgeable providers. Adding a provider means adding an entry here,
 * plus a test against the fake HTTP client; no new class.
 *
 * `fields` drives both the settings form and the REST whitelist: only keys listed here can be written.
 */
final class ProviderSpecs {
	/** @return array<string, array<string, mixed>> */
	public static function all(): array {
		return array(
			// Fastly purging API: https://www.fastly.com/documentation/reference/api/purging/
			// Checked against the vendor docs on 2026-11-24.
			'fastly'     => array(
				'id'          => 'fastly',
				'label'       => 'Fastly',
				'tier'        => Tier::CDN,
				'secrets'     => array( 'FASTLY_TOKEN' ),
				'settings'    => array( 'fastly_service_id' ),
				'fields'      => array(
					array(
						'key'   => 'fastly_service_id',
						'kind'  => 'setting',
						'label' => 'Fastly service ID',
					),
					array(
						'key'   => 'FASTLY_TOKEN',
						'kind'  => 'secret',
						'label' => 'Fastly API token (purge scope)',
					),
				),
				'all'         => array(
					'method'  => 'POST',
					'url'     => 'https://api.fastly.com/service/{fastly_service_id}/purge_all',
					'headers' => array( 'Fastly-Key' => '{FASTLY_TOKEN}' ),
				),
				'url'         => array(
					'method'       => 'POST',
					'url'          => 'https://api.fastly.com/purge/{url_noscheme}',
					'headers'      => array( 'Fastly-Key' => '{FASTLY_TOKEN}' ),
					'soft_headers' => array( 'Fastly-Soft-Purge' => '1' ),
				),
				// Purge by surrogate key, many keys per request (the key list is space separated, at most 256).
				'tags'        => array(
					'method'       => 'POST',
					'url'          => 'https://api.fastly.com/service/{fastly_service_id}/purge',
					'headers'      => array(
						'Fastly-Key'    => '{FASTLY_TOKEN}',
						'Surrogate-Key' => '{tags}',
					),
					'soft_headers' => array( 'Fastly-Soft-Purge' => '1' ),
					'batch'        => 256,
				),
				'test'        => array(
					'method'  => 'GET',
					'url'     => 'https://api.fastly.com/service/{fastly_service_id}',
					'headers' => array( 'Fastly-Key' => '{FASTLY_TOKEN}' ),
				),
				'fingerprint' => array(
					'header'   => 'x-cache',
					'pattern'  => '/HIT/i',
					'requires' => array( 'x-served-by', '/^cache-/i' ),
				),
			),
			// Bunny docs: https://docs.bunny.net/api-reference/core/pull-zone/purge-cache and .../core/purge/purge-url
			// Checked against the vendor docs on 2026-11-24.
			'bunny'      => array(
				'id'          => 'bunny',
				'label'       => 'Bunny CDN',
				'tier'        => Tier::CDN,
				'secrets'     => array( 'BUNNY_ACCESS_KEY' ),
				'settings'    => array( 'bunny_pullzone_id' ),
				'fields'      => array(
					array(
						'key'   => 'bunny_pullzone_id',
						'kind'  => 'setting',
						'label' => 'Bunny pull zone ID',
					),
					array(
						'key'   => 'BUNNY_ACCESS_KEY',
						'kind'  => 'secret',
						'label' => 'Bunny account API key',
					),
				),
				'all'         => array(
					'method'  => 'POST',
					'url'     => 'https://api.bunny.net/pullzone/{bunny_pullzone_id}/purgeCache',
					'headers' => array( 'AccessKey' => '{BUNNY_ACCESS_KEY}' ),
				),
				'url'         => array(
					'method'  => 'POST',
					// exactPath: a URL ending in "/" would otherwise purge everything below it (the home page would purge the whole site).
					'url'     => 'https://api.bunny.net/purge?url={url_encoded}&async=false&exactPath=true',
					'headers' => array( 'AccessKey' => '{BUNNY_ACCESS_KEY}' ),
				),
				'test'        => array(
					'method'  => 'GET',
					'url'     => 'https://api.bunny.net/pullzone/{bunny_pullzone_id}',
					'headers' => array( 'AccessKey' => '{BUNNY_ACCESS_KEY}' ),
				),
				'fingerprint' => array(
					'header'  => 'cdn-cache',
					'pattern' => '/^HIT/i',
				),
			),
			// KeyCDN API: https://www.keycdn.com/api (purge is limited to 1 request per second, so URLs go in batches).
			// Checked against the vendor docs on 2026-11-24.
			'keycdn'     => array(
				'id'          => 'keycdn',
				'label'       => 'KeyCDN',
				'tier'        => Tier::CDN,
				'secrets'     => array( 'KEYCDN_API_KEY' ),
				'settings'    => array( 'keycdn_zone_id' ),
				'fields'      => array(
					array(
						'key'   => 'keycdn_zone_id',
						'kind'  => 'setting',
						'label' => 'KeyCDN zone ID',
					),
					array(
						'key'   => 'KEYCDN_API_KEY',
						'kind'  => 'secret',
						'label' => 'KeyCDN API key',
					),
				),
				'all'         => array(
					'method'  => 'GET',
					'url'     => 'https://api.keycdn.com/zones/purge/{keycdn_zone_id}.json',
					'headers' => array( 'Authorization' => 'Basic {basic:KEYCDN_API_KEY}' ),
				),
				'url'         => array(
					'method'  => 'DELETE',
					'url'     => 'https://api.keycdn.com/zones/purgeurl/{keycdn_zone_id}.json',
					'headers' => array( 'Authorization' => 'Basic {basic:KEYCDN_API_KEY}' ),
					'body'    => array( 'urls' => '{urls_noscheme}' ),
					'batch'   => 50,
				),
				'test'        => array(
					'method'  => 'GET',
					'url'     => 'https://api.keycdn.com/zones/{keycdn_zone_id}.json',
					'headers' => array( 'Authorization' => 'Basic {basic:KEYCDN_API_KEY}' ),
				),
				'fingerprint' => array(
					'header'   => 'x-cache',
					'pattern'  => '/HIT/i',
					'requires' => array( 'server', '/keycdn/i' ),
				),
			),
			// CDN77 API v3: https://client.cdn77.com/support/api-reference/v3/jobs/purge-all and .../jobs/purge
			// Endpoints and the Bearer token checked against api.cdn77.com/v3/docs/v3.json on 2026-11-30.
			'cdn77'      => array(
				'id'          => 'cdn77',
				'label'       => 'CDN77',
				'tier'        => Tier::CDN,
				'secrets'     => array( 'CDN77_TOKEN' ),
				'settings'    => array( 'cdn77_resource_id' ),
				'fields'      => array(
					array(
						'key'     => 'cdn77_resource_id',
						'kind'    => 'setting',
						'label'   => 'CDN77 resource ID',
						'pattern' => '/^\d{1,12}$/',
					),
					array(
						'key'   => 'CDN77_TOKEN',
						'kind'  => 'secret',
						'label' => 'CDN77 API token',
					),
				),
				'all'         => array(
					'method'  => 'POST',
					'url'     => 'https://api.cdn77.com/v3/cdn/{cdn77_resource_id}/job/purge-all',
					'headers' => array( 'Authorization' => 'Bearer {CDN77_TOKEN}' ),
				),
				'url'         => array(
					'method'  => 'POST',
					'url'     => 'https://api.cdn77.com/v3/cdn/{cdn77_resource_id}/job/purge/paths',
					'headers' => array( 'Authorization' => 'Bearer {CDN77_TOKEN}' ),
					'body'    => array( 'paths' => '{urls_paths}' ),
					'batch'   => 100,
				),
				'test'        => array(
					'method'  => 'GET',
					'url'     => 'https://api.cdn77.com/v3/cdn/{cdn77_resource_id}',
					'headers' => array( 'Authorization' => 'Bearer {CDN77_TOKEN}' ),
				),
				'fingerprint' => array(
					'header'  => 'x-77-cache',
					'pattern' => '/HIT/i',
				),
			),
			// Amazon CloudFront invalidations: https://docs.aws.amazon.com/cloudfront/latest/APIReference/API_CreateInvalidation.html
			// Signed with AWS Signature Version 4 (see AwsSigV4). Use an IAM user that may only call cloudfront:CreateInvalidation
			// and cloudfront:GetDistribution on this distribution. An invalidation finishes a few minutes after the call.
			'cloudfront' => array(
				'id'          => 'cloudfront',
				'label'       => 'Amazon CloudFront',
				'tier'        => Tier::CDN,
				'secrets'     => array( 'AWS_ACCESS_KEY_ID', 'AWS_SECRET_ACCESS_KEY' ),
				'settings'    => array( 'cloudfront_distribution_id' ),
				'fields'      => array(
					array(
						'key'     => 'cloudfront_distribution_id',
						'kind'    => 'setting',
						'label'   => 'CloudFront distribution ID',
						'pattern' => '/^[A-Z0-9]{8,20}$/',
					),
					array(
						'key'   => 'AWS_ACCESS_KEY_ID',
						'kind'  => 'secret',
						'label' => 'AWS access key ID',
					),
					array(
						'key'   => 'AWS_SECRET_ACCESS_KEY',
						'kind'  => 'secret',
						'label' => 'AWS secret access key',
					),
				),
				'all'         => array(
					'method'    => 'POST',
					'url'       => 'https://cloudfront.amazonaws.com/2020-05-31/distribution/{cloudfront_distribution_id}/invalidation',
					'body_type' => 'cloudfront',
					'sign'      => array(
						'service' => 'cloudfront',
						'region'  => 'us-east-1',
						'key'     => 'AWS_ACCESS_KEY_ID',
						'secret'  => 'AWS_SECRET_ACCESS_KEY',
					),
				),
				'url'         => array(
					'method'    => 'POST',
					'url'       => 'https://cloudfront.amazonaws.com/2020-05-31/distribution/{cloudfront_distribution_id}/invalidation',
					'body_type' => 'cloudfront',
					'batch'     => 100,
					'sign'      => array(
						'service' => 'cloudfront',
						'region'  => 'us-east-1',
						'key'     => 'AWS_ACCESS_KEY_ID',
						'secret'  => 'AWS_SECRET_ACCESS_KEY',
					),
				),
				'test'        => array(
					'method' => 'GET',
					'url'    => 'https://cloudfront.amazonaws.com/2020-05-31/distribution/{cloudfront_distribution_id}',
					'sign'   => array(
						'service' => 'cloudfront',
						'region'  => 'us-east-1',
						'key'     => 'AWS_ACCESS_KEY_ID',
						'secret'  => 'AWS_SECRET_ACCESS_KEY',
					),
				),
				'fingerprint' => array(
					'header'  => 'x-cache',
					'pattern' => '/Hit from cloudfront/i',
				),
			),
			// Sucuri documents only a whole-cache clear; the API host differs between sources (waf / wafx), so confirm on a real account.
			'sucuri'     => array(
				'id'          => 'sucuri',
				'label'       => 'Sucuri Firewall',
				'tier'        => Tier::CDN,
				'secrets'     => array( 'SUCURI_API_KEY', 'SUCURI_API_SECRET' ),
				'settings'    => array(),
				'fields'      => array(
					array(
						'key'   => 'SUCURI_API_KEY',
						'kind'  => 'secret',
						'label' => 'Sucuri API key',
					),
					array(
						'key'   => 'SUCURI_API_SECRET',
						'kind'  => 'secret',
						'label' => 'Sucuri API secret',
					),
				),
				'all'         => array(
					'method'    => 'POST',
					'url'       => 'https://waf.sucuri.net/api?v2',
					'body_type' => 'form',
					'body'      => array(
						'k' => '{SUCURI_API_KEY}',
						's' => '{SUCURI_API_SECRET}',
						'a' => 'clear_cache',
					),
				),
				'fingerprint' => array(
					'header'  => 'x-sucuri-cache',
					'pattern' => '/HIT/i',
				),
			),
			// A generic outgoing webhook, for anything without its own layer: a headless front end (Next.js
			// revalidation, a Netlify or Vercel deploy hook), a custom CDN, an internal service. The URL is a
			// secret because it often carries a token. Not tied to a vendor, so there are no docs to verify against.
			'webhook'    => array(
				'id'       => 'webhook',
				'label'    => 'Custom webhook',
				'tier'     => Tier::CDN,
				'secrets'  => array( 'PURGE_WEBHOOK_URL' ),
				'settings' => array(),
				'fields'   => array(
					array(
						'key'     => 'PURGE_WEBHOOK_URL',
						'kind'    => 'secret',
						'label'   => 'Webhook URL (https://..., may contain a token)',
						'pattern' => '#^https?://[^\s/]+\S*$#i',
					),
				),
				'all'      => array(
					'method' => 'POST',
					'url'    => '{PURGE_WEBHOOK_URL}',
					'body'   => array(
						'event' => 'purge',
						'all'   => true,
					),
				),
				'url'      => array(
					'method' => 'POST',
					'url'    => '{PURGE_WEBHOOK_URL}',
					'batch'  => 100,
					'body'   => array(
						'event' => 'purge',
						'all'   => false,
						'urls'  => '{urls}',
					),
				),
				'test'     => array(
					'method' => 'POST',
					'url'    => '{PURGE_WEBHOOK_URL}',
					'body'   => array( 'event' => 'test' ),
				),
			),
		);
	}

	/** @return array<string, string> key => 'secret'|'setting', for every writable provider field. */
	public static function writableFields(): array {
		$out = array();
		foreach ( self::all() as $spec ) {
			foreach ( $spec['fields'] as $f ) {
				$out[ $f['key'] ] = $f['kind'];
			}
		}
		return $out;
	}

	/** Whether a value may be saved for a field; a field without a `pattern` accepts anything. */
	public static function accepts( string $key, string $value ): bool {
		foreach ( self::all() as $spec ) {
			foreach ( $spec['fields'] as $f ) {
				if ( $f['key'] === $key && isset( $f['pattern'] ) ) {
					return 1 === preg_match( (string) $f['pattern'], $value );
				}
			}
		}
		return true;
	}
}
