<?php
namespace PurgeKit\Inspector;

/**
 * Finds, in a page's HTML, the files that page builders and optimisers generate. Their address contains the plugin's own
 * folder, so a page that loads one proves the plugin is working for visitors. Keys are the ids of the matching file layers.
 * Folders: Spectra (uploads/uag-plugin) and Fast Velocity Minify (cache/fvm/min) were read in their source; the others are
 * the folders the plugins document and use for years.
 */
final class AssetMarkers {
	private const PATHS = array(
		'perfmatters'           => '/cache/perfmatters/',
		'autoptimize'           => '/cache/autoptimize/',
		'fast-velocity-minify'  => '/cache/fvm/',
		'elementor-files'       => '/uploads/elementor/',
		'divi-static'           => '/et-cache/',
		'beaver-builder-assets' => '/uploads/bb-plugin/cache/',
		'spectra'               => '/uploads/uag-plugin/',
		'oxygen-universal-css'  => '/uploads/oxygen/css/',
	);

	/** @return string[] The layer ids whose files the HTML loads. */
	public static function scan( string $html ): array {
		$found = array();
		foreach ( self::PATHS as $id => $path ) {
			if ( false !== stripos( $html, $path ) ) {
				$found[] = $id;
			}
		}
		return $found;
	}

	/** @return string[] Every layer id that can be checked this way. */
	public static function ids(): array {
		return array_keys( self::PATHS );
	}
}
