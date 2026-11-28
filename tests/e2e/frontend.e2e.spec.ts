import { test, expect } from '@playwright/test'

test.describe('Frontend', () => {
  test('prima pagină are titlul și butonul pentru lista de cherestea', async ({ page }) => {
    await page.goto('http://localhost:3000')

    await expect(page).toHaveTitle(/Mateka Pro Distribution/)
    await expect(page.locator('h1').first()).toHaveText('Cherestea și materiale de construcții în Tulcea')
    await expect(page.getByRole('link', { name: /Fă lista de cherestea/ }).first()).toBeVisible()
  })

  test('lista de cherestea calculează volumul', async ({ page }) => {
    await page.goto('http://localhost:3000/cherestea/lista')

    await page.getByLabel('Tip').first().selectOption({ label: 'Scândură' })
    await page.getByLabel('Dimensiune').first().selectOption({ label: '2,5 × 15 cm' })
    await page.getByLabel('Lungime').first().selectOption({ label: '4 m' })
    await page.getByLabel('Bucăți', { exact: true }).first().fill('20')

    await expect(page.locator('output').first()).toHaveText('0,300 m³')
  })
})
