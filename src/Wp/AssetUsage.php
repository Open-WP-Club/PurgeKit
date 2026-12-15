<?php
namespace PurgeKit\Wp;

use PurgeKit\Inspector\AssetMarkers;
use PurgeKit\Services;

/** For each plugin that generates files: is it installed, and do the checked pages really load its files? */
final class AssetUsage {
	/**
	 * @param array<string,mixed>|null $probe The latest check of the site's pages.
	 * @return array<int,array{id:string,label:string,installed:bool,seen:int|null,total:int}>
	 */
	public static function rows( Services $services, ?array $probe ): array {
		$pages = array_values(
			array_filter(
				(array) ( $probe['pages'] ?? array() ),
				static fn( $p ) => isset( $p['assets'] ) && ! in_array( $p['verdict'] ?? '', array( 'unreachable', 'error' ), true )
			)
		);
		$rows  = array();
		foreach ( AssetMarkers::ids() as $id ) {
			$layer = $services->registry->find( $id );
			if ( ! $layer ) {
				continue;
			}
			$rows[] = array(
				'id'        => $id,
				'label'     => $layer->label(),
				'installed' => $layer->detect(),
				'seen'      => array() === $pages ? null : count( array_filter( $pages, static fn( $p ) => in_array( $id, (array) $p['assets'], true ) ) ),
				'total'     => count( $pages ),
			);
		}
		return $rows;
	}
}
