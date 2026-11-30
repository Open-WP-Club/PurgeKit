<?php
namespace PurgeKit\Layers;

/**
 * A layer that is shown whenever its cache exists, and can always be purged on its own, but only joins
 * "purge everything" when the site owner switched that on in Settings. Resetting it has a cost (OPcache
 * recompiles, APCu is shared with other applications), so it is never part of an automatic purge by default.
 */
interface OptInPurge {
	/** Whether a purge of everything (no layer chosen) includes this layer. */
	public function inFullPurge(): bool;
}
