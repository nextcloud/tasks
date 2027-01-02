/**
 * SPDX-FileCopyrightText: 2027 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import { translate as t } from '@nextcloud/l10n'

/**
 * Returns the CSS class for a priority
 *
 * @param {number} priority The priority of a task, from 1 (highest) to 9 (lowest), or 0 if not set
 * @return {string|null} The class, or null if no priority is set
 */
export function priorityClass(priority) {
	if (+priority > 5) {
		return 'priority--low'
	}
	if (+priority === 5) {
		return 'priority--medium'
	}
	if (+priority > 0) {
		return 'priority--high'
	}
	return null
}

/**
 * Returns the description of a priority
 *
 * @param {number} priority The priority of a task, from 1 (highest) to 9 (lowest), or 0 if not set
 * @return {string} The translated description
 */
export function priorityString(priority) {
	if (+priority > 5) {
		return t('tasks', 'Priority {priority}: low', { priority })
	}
	if (+priority === 5) {
		return t('tasks', 'Priority {priority}: medium', { priority })
	}
	if (+priority > 0) {
		return t('tasks', 'Priority {priority}: high', { priority })
	}
	return t('tasks', 'No priority assigned')
}
