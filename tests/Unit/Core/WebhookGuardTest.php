<?php
namespace PurgeKit\Tests\Unit\Core;

use PHPUnit\Framework\TestCase;
use PurgeKit\Core\AttemptLimiter;
use PurgeKit\Core\WebhookSignature;
use PurgeKit\Tests\Fakes\FakeStore;

final class WebhookGuardTest extends TestCase {
	public function test_a_fresh_signature_is_valid(): void {
		$sig = WebhookSignature::sign( 'k', 1000000000, '{"all":true}' );
		$this->assertTrue( WebhookSignature::valid( 'k', '1000000000', '{"all":true}', $sig, 1000000100 ) );
	}

	public function test_a_changed_body_wrong_key_or_old_timestamp_is_rejected(): void {
		$sig = WebhookSignature::sign( 'k', 1000000000, '{"all":true}' );
		$this->assertFalse( WebhookSignature::valid( 'k', '1000000000', '{"all":false}', $sig, 1000000100 ) );
		$this->assertFalse( WebhookSignature::valid( 'other', '1000000000', '{"all":true}', $sig, 1000000100 ) );
		$this->assertFalse( WebhookSignature::valid( 'k', '1000000000', '{"all":true}', $sig, 1000000000 + WebhookSignature::TOLERANCE + 1 ) );
		$this->assertFalse( WebhookSignature::valid( 'k', 'abc', '', $sig, 1000000000 ) );
		$this->assertFalse( WebhookSignature::valid( '', '1000000000', '', '', 1000000000 ) );
	}

	public function test_a_caller_is_locked_out_after_too_many_failures_and_freed_after_the_window(): void {
		$l = new AttemptLimiter( new FakeStore(), 3, 900 );
		$this->assertFalse( $l->locked( '1.2.3.4', 100 ) );
		$l->fail( '1.2.3.4', 100 );
		$l->fail( '1.2.3.4', 110 );
		$this->assertFalse( $l->locked( '1.2.3.4', 120 ) );
		$l->fail( '1.2.3.4', 120 );
		$this->assertTrue( $l->locked( '1.2.3.4', 130 ) );
		$this->assertFalse( $l->locked( '5.6.7.8', 130 ), 'Other callers are not affected.' );
		$this->assertFalse( $l->locked( '1.2.3.4', 100 + 900 ), 'The lock ends with the window.' );
	}

	public function test_a_good_request_clears_the_count_and_no_plain_address_is_stored(): void {
		$store = new FakeStore();
		$l     = new AttemptLimiter( $store, 3, 900 );
		$l->fail( '1.2.3.4', 100 );
		$this->assertStringNotContainsString( '1.2.3.4', (string) json_encode( $store->data ) );
		$l->clear( '1.2.3.4', 101 );
		$this->assertSame( array(), $store->data['webhook_failures'] );
	}
}
