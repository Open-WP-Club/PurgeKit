<?php
namespace PurgeKit\Core;

final class PurgePlan {
	/** @param string[] $tags Cache tags (surrogate keys). Layers that cannot purge by tag use the URLs. */
	public function __construct( public bool $all, public array $urls = array(), public array $tags = array(), public array $reasons = array(), public bool $deep = true ) {}

	/** @param bool $deep False: page caches and CDNs only, not the object cache, PHP caches or generated files. */
	public static function everything( bool $deep = true ): self {
		return new self( true, array(), array(), array(), $deep );
	}

	public static function forUrls( array $urls, array $tags = array() ): self {
		return new self( false, $urls, $tags );
	}

	public function isEmpty(): bool {
		return ! $this->all && array() === $this->urls && array() === $this->tags;
	}
}
