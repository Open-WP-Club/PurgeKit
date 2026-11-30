<?php
namespace PurgeKit\Tests\Unit\Layers;

use PHPUnit\Framework\TestCase;
use PurgeKit\Layers\AwsSigV4;

final class AwsSigV4Test extends TestCase {
	/** The "get-vanilla" case of AWS's published Signature Version 4 test suite. */
	public function test_matches_the_published_aws_test_vector(): void {
		$out = AwsSigV4::sign( 'GET', '/', '', array( 'host' => 'example.amazonaws.com' ), '', 'AKIDEXAMPLE', 'wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY', 'us-east-1', 'service', gmmktime( 12, 36, 0, 8, 30, 2015 ) );
		$this->assertSame( '20150830T123600Z', $out['x-amz-date'] );
		$this->assertSame( 'AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE/20150830/us-east-1/service/aws4_request, SignedHeaders=host;x-amz-date, Signature=5fa00fa31553b73ebf1942676e86291e8372ff2a2260956d9b8aae1d763fbf31', $out['Authorization'] );
	}
}
