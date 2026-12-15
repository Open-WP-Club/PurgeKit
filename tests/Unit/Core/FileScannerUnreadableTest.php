<?php
namespace PurgeKit\Tests\Unit\Core;

use PHPUnit\Framework\TestCase;
use PurgeKit\Detect\FileScanner;
use PurgeKit\Tests\Fakes\FakeStore;

final class FileScannerUnreadableTest extends TestCase {
	public function test_an_unreadable_subfolder_does_not_stop_the_scan(): void {
		if ( 0 === posix_geteuid() ) {
			$this->markTestSkipped( 'root can read everything.' );
		}
		$root = sys_get_temp_dir() . '/purgekit-scan-' . uniqid();
		mkdir( $root . '/ok', 0777, true );
		mkdir( $root . '/locked', 0777, true );
		file_put_contents( $root . '/ok/a.php', '1' );
		chmod( $root . '/locked', 0000 );
		try {
			$scanner = new FileScanner( new FakeStore(), array( $root ), array( 'php' ) );
			$this->assertFalse( $scanner->scan(), 'The first scan only records a baseline.' );
			file_put_contents( $root . '/ok/b.php', '2' );
			$this->assertTrue( $scanner->scan(), 'A change next to the unreadable folder is still seen.' );
		} finally {
			chmod( $root . '/locked', 0755 );
			array_map( 'unlink', glob( $root . '/ok/*' ) );
			rmdir( $root . '/ok' );
			rmdir( $root . '/locked' );
			rmdir( $root );
		}
	}
}
