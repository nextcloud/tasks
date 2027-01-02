<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2027 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\Tasks\Tests\Unit\Dashboard;

use OCA\Tasks\Dashboard\TasksWidget;
use OCA\Tasks\Service\SettingsService;
use OCP\AppFramework\Services\IInitialState;
use OCP\IL10N;
use PHPUnit\Framework\TestCase;

class TasksWidgetTest extends TestCase {
	public function testLoadProvidesDefaultCalendar(): void {
		$settingsService = $this->createMock(SettingsService::class);
		$settingsService->method('get')->willReturn(['defaultCalendarId' => 'work', 'showHidden' => false]);
		$initialState = $this->createMock(IInitialState::class);
		$initialState->expects($this->once())
			->method('provideInitialState')
			->with('defaultCalendarId', 'work');

		$widget = new TasksWidget($this->createMock(IL10N::class), $settingsService, $initialState);
		$widget->load();
	}
}
