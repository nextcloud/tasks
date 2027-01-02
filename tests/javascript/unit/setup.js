import { OC } from './OC.js'

// eslint-disable-next-line n/no-unpublished-import
import MockDate from 'mockdate'

import { afterAll } from 'vitest'

// Set date to fixed value
MockDate.set(new Date('2019-01-01T12:34:56'))

// Let node:events accept the EventTarget of happy-dom, p-queue passes itself to setMaxListeners()
global.EventTarget[Symbol.for('nodejs.event_target')] = true

global.OC = new OC()

// Mock nextcloud translate functions
global.t = function(app, string) {
	return string
}

global.n = function(app, singular, plural, count) {
	return singular
}

global.OCA = {}
global.OCA.Tasks = {}

afterAll(() => {
	MockDate.reset()
})
