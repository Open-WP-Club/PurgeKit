<?php
namespace PurgeKit\Core;

/** Counts failed attempts per caller and locks the caller out for a while after too many. Callers are stored hashed. */
final class AttemptLimiter {
	private const KEY         = 'webhook_failures';
	private const MAX_TRACKED = 100;

	public function __construct( private Store $store, private int $max = 10, private int $window = 900 ) {}

	public function locked( string $caller, int $now ): bool {
		$entry = $this->all( $now )[ $this->id( $caller ) ] ?? null;
		return null !== $entry && $entry['n'] >= $this->max;
	}

	public function fail( string $caller, int $now ): void {
		$all        = $this->all( $now );
		$id         = $this->id( $caller );
		$all[ $id ] = array(
			'n' => ( $all[ $id ]['n'] ?? 0 ) + 1,
			't' => $all[ $id ]['t'] ?? $now,
		);
		$this->store->set( self::KEY, array_slice( $all, -self::MAX_TRACKED, null, true ) );
	}

	public function clear( string $caller, int $now ): void {
		$all = $this->all( $now );
		unset( $all[ $this->id( $caller ) ] );
		$this->store->set( self::KEY, $all );
	}

	private function id( string $caller ): string {
		return substr( hash( 'sha256', $caller ), 0, 16 );
	}

	/** @return array<string,array{n:int,t:int}> Entries whose window has passed are dropped. */
	private function all( int $now ): array {
		$raw = $this->store->get( self::KEY, array() );
		$out = array();
		foreach ( is_array( $raw ) ? $raw : array() as $id => $e ) {
			if ( is_array( $e ) && isset( $e['n'], $e['t'] ) && $now - (int) $e['t'] < $this->window ) {
				$out[ (string) $id ] = array(
					'n' => (int) $e['n'],
					't' => (int) $e['t'],
				);
			}
		}
		return $out;
	}
}
