// Puente ESM hacia el mock CommonJS de Blobs (solo desarrollo local).
import mock from './blobs-mock.js'

export const getStore = mock.getStore
export const setEnvironmentContext = mock.setEnvironmentContext
export const connectLambda = mock.connectLambda
export const getDeployStore = mock.getStore
