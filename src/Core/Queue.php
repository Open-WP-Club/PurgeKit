<?php
namespace PurgeKit\Core;

final class Queue {
	private const KEY = 'queue';

	/** Past this many different pending changes (a bulk import) the queue turns into one site-wide change. */
	public const MAX_ROWS = 300;

	public function __construct( private Store $store ) {}

	public function add( Change $change ): void {
		$items = $this->load();
		$row   = array(
			'type'      => $change->type,
			'urls'      => $change->urls,
			'site_wide' => $change->site_wide,
			'context'   => $change->context,
			'deep'      => $change->deep,
		);
		$now   = time();
		$this->store->set( 'queue_events', $this->events() + 1 );
		if ( ! $items || (int) $this->store->get( 'queue_first_at', 0 ) <= 0 ) {
			$this->store->set( 'queue_first_at', $now );
		}
		$this->store->set( 'queue_last_at', $now );
		foreach ( $items as $existing ) {
			if ( 'queue_overflow' === $existing['type'] ) {
				return; // Everything is purged anyway.
			}
			if ( $existing['site_wide'] === $row['site_wide'] && $existing['urls'] === $row['urls'] && $existing['type'] === $row['type'] && ( $existing['deep'] ?? true ) === $row['deep'] && ( $existing['context'] ?? array() ) == $row['context'] ) { // phpcs:ignore Universal.Operators.StrictComparisons.LooseEqual -- array order is irrelevant here.
				return;
			}
		}
		if ( count( $items ) >= self::MAX_ROWS ) {
			$deep = $row['deep'];
			foreach ( $items as $existing ) {
				$deep = $deep || ( $existing['site_wide'] && ( $existing['deep'] ?? true ) );
			}
			// Keeping and rewriting thousands of rows on every save would slow the import down more than a full purge costs.
			$items = array(
				array(
					'type'      => 'queue_overflow',
					'urls'      => array(),
					'site_wide' => true,
					'context'   => array( 'rows' => count( $items ) ),
					'deep'      => $deep,
				),
			);
		} else {
			$items[] = $row;
		}
		$this->store->set( self::KEY, $items );
	}

	/** How many changes were reported since the last flush, before duplicates were folded together. */
	public function events(): int {
		return max( 0, (int) $this->store->get( 'queue_events', 0 ) );
	}

	public function count(): int {
		return count( $this->load() );
	}

	/**
	 * @param bool $escalate Collapse everything into one site-wide change when any change is site-wide.
	 *                       Rules turn this off so they can still see what happened.
	 * @return Change[]
	 */
	public function drain( bool $escalate = true ): array {
		$changes = $this->peek( $escalate );
		$this->store->delete( self::KEY );
		$this->store->delete( 'queue_first_at' );
		$this->store->delete( 'queue_last_at' );
		$this->store->delete( 'queue_events' );
		return $changes;
	}

	/**
	 * Same result as drain() but leaves the queue untouched (used by the dry-run preview).
	 *
	 * @return Change[]
	 */
	public function peek( bool $escalate = true ): array {
		$items = $this->load();

		if ( $escalate ) {
			$wide = array_filter( $items, static fn( array $i ) => $i['site_wide'] );
			if ( $wide ) {
				return array( Change::siteWide( 'escalated', array(), array() !== array_filter( $wide, static fn( array $i ) => $i['deep'] ?? true ) ) );
			}
		}
		return array_map( static fn( array $i ) => new Change( $i['type'], $i['urls'], (bool) $i['site_wide'], $i['context'], (bool) ( $i['deep'] ?? true ) ), $items );
	}

	private function load(): array {
		$items = $this->store->get( self::KEY, array() );
		return is_array( $items ) ? $items : array();
	}
}
