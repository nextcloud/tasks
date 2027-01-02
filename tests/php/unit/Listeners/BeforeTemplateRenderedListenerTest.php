<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2027 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\Tasks\Tests\Unit\Listeners;

use OCA\Tasks\Listeners\BeforeTemplateRenderedListener;
use OCA\Tasks\Service\SettingsService;
use OCP\AppFramework\Http\Events\BeforeTemplateRenderedEvent;
use OCP\AppFramework\Http\TemplateResponse;
use OCP\AppFramework\Services\IInitialState;
use OCP\IRequest;
use PHPUnit\Framework\TestCase;

class BeforeTemplateRenderedListenerTest extends TestCase {
	public function provideRequests(): array {
		return [
			'call' => ['/call/abcdef', true, true],
			'Talk' => ['/apps/spreed', true, true],
			'public call' => ['/call/abcdef', false, false],
			'other app' => ['/apps/files', true, false],
		];
	}

	/**
	 * @dataProvider provideRequests
	 */
	public function testProvidesDefaultCalendarInTalk(string $path, bool $loggedIn, bool $expected): void {
		$request = $this->createMock(IRequest::class);
		$request->method('getPathInfo')->willReturn($path);
		$settingsService = $this->createMock(SettingsService::class);
		$settingsService->method('get')->willReturn(['defaultCalendarId' => 'work', 'showHidden' => false]);
		$initialState = $this->createMock(IInitialState::class);
		$initialState->expects($expected ? $this->once() : $this->never())
			->method('provideInitialState')
			->with('defaultCalendarId', 'work');

		$listener = new BeforeTemplateRenderedListener($request, $settingsService, $initialState);
		$listener->handle(new BeforeTemplateRenderedEvent($loggedIn, new TemplateResponse('spreed', 'index')));
	}
}
