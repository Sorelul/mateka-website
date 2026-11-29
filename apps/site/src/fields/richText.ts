import { EXPERIMENTAL_TableFeature, type FeatureProviderServer } from '@payloadcms/richtext-lexical'

/**
 * Editorul pentru descrierile de produs: cel implicit + tabele (fișele tehnice de BCA și vopsele
 * de pe site-ul vechi au tabele). Folosit și de importul de pe site-ul vechi, ca HTML-ul să fie
 * convertit cu exact aceleași funcții.
 */
export const productDescriptionFeatures = ({
  defaultFeatures,
}: {
  defaultFeatures: FeatureProviderServer<unknown, unknown, unknown>[]
}) => [...defaultFeatures, EXPERIMENTAL_TableFeature()]
