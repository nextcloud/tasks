/**
 * SPDX-FileCopyrightText: 2027 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import { translate as t } from '@nextcloud/l10n'

/**
 * Returns an explanation why the tasks of a list cannot be edited, if the list is a Deck board
 *
 * @param {object} calendar The calendar
 * @return {string|undefined} The explanation, undefined if the calendar is no read-only Deck board
 */
export function deckReadOnlyHint(calendar) {
	if (calendar.readOnly && calendar.id.startsWith('app-generated--deck--board-')) {
		return t('tasks', 'Tasks from Deck are read-only')
	}
	return undefined
}
