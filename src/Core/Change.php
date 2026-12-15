<?php
namespace PurgeKit\Core;

final class Change {
	public function __construct(
		public string $type,
		public array $urls = array(),
		public bool $site_wide = false,
		public array $context = array(),
		/** For a site-wide change: false when page caches are enough and the object cache, OPcache and generated files can stay. */
		public bool $deep = true
	) {}

	public static function forUrls( string $type, array $urls, array $context = array() ): self {
		return new self( $type, $urls, false, $context );
	}

	public static function siteWide( string $type, array $context = array(), bool $deep = true ): self {
		return new self( $type, array(), true, $context, $deep );
	}
}
