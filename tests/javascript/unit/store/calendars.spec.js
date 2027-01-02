/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import { showError } from '@nextcloud/dialogs'
import { describe, expect, it, vi } from 'vitest'
import calendars from '../../../../src/store/calendars.js'
import logger from '../../../../src/utils/logger.js'

vi.mock('@nextcloud/dialogs', () => ({
	showError: vi.fn(),
}))

const validTask = `BEGIN:VCALENDAR
VERSION:2.0
PRODID:-//Nextcloud Tasks 0.18.1
BEGIN:VTODO
UID:valid-task-001
DTSTAMP:20261124T100000Z
CREATED:20261124T100000Z
SUMMARY:Valid task
END:VTODO
END:VCALENDAR`

const invalidTask = `BEGIN:VCALENDAR
VERSION:2.0
PRODID:-//example//nonproduct//EN
BEGIN:VTODO
UID:relatedto-broken-001
DTSTAMP:20261124T100000Z
CREATED:20261124T100000Z
SUMMARY:Malformed subtask link
RELATED-TO;PARENT=parent-task-001
END:VTODO
END:VCALENDAR`

describe('calendars store', () => {
	it('skips an invalid task instead of dropping the calendar', async () => {
		const items = [
			{ data: validTask, url: '/remote.php/dav/calendars/user/test/valid.ics' },
			{ data: invalidTask, url: '/remote.php/dav/calendars/user/test/broken.ics' },
		]
		const calendar = {
			tasks: {},
			loadedCompleted: false,
			dav: {
				calendarQuery: vi.fn().mockResolvedValue(items),
			},
		}
		const commits = []
		const context = {
			commit: vi.fn((name, payload) => commits.push([name, payload])),
			getters: {
				getTasksByParent: () => [],
				getTaskByUid: () => undefined,
			},
		}
		const loggerError = vi.spyOn(logger, 'error').mockImplementation(() => {})

		const result = await calendars.actions.getTasksFromCalendar(context, { calendar })

		expect(result).toHaveLength(1)
		expect(result[0].uid).toBe('valid-task-001')
		expect(commits.some(([name]) => name === 'deleteCalendar')).toBe(false)
		const append = commits.find(([name]) => name === 'appendTasksToCalendar')
		expect(append[1].tasks).toHaveLength(1)
		expect(loggerError).toHaveBeenCalledWith(
			'Could not load task from /remote.php/dav/calendars/user/test/broken.ics',
			{ error: expect.any(Error) },
		)
		expect(showError).toHaveBeenCalledWith('One or more tasks could not be loaded because their calendar data is invalid.')

		loggerError.mockRestore()
	})
})
