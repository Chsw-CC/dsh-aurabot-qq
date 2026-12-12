import { internalMethods } from './base.ts'
import getStoreFunction from '../../encoder/system/store/getStore.ts'
import getSellerCenterFunction from '../../encoder/system/store/getSellerCenter.ts'
import addToCartFunction from '../../encoder/system/store/personal/addToCart.ts'
import removeFromCartFunction from '../../encoder/system/store/personal/removeFromCart.ts'
import getFavoritesFunction from '../../encoder/system/store/personal/getFavorites.ts'
import getFollowedStoresFunction from '../../encoder/system/store/personal/getFollowedStores.ts'
import getPendingPaymentOrdersFunction from '../../encoder/system/store/personal/orders/getPendingPaymentOrders.ts'
import getPendingReceiptOrdersFunction from '../../encoder/system/store/personal/orders/getPendingReceiptOrders.ts'
import getPendingConfirmationOrdersFunction from '../../encoder/system/store/personal/orders/getPendingConfirmationOrders.ts'
import getPendingReviewOrdersFunction from '../../encoder/system/store/personal/orders/getPendingReviewOrders.ts'
import getCompletedOrdersFunction from '../../encoder/system/store/personal/orders/getCompletedOrders.ts'
import getAfterSaleOrdersFunction from '../../encoder/system/store/personal/orders/getAfterSaleOrders.ts'
import { parseStore } from '../../decoder/messages/system/store/Store.ts'
import { parseSellerCenter } from '../../decoder/messages/system/store/SellerCenter.ts'
export const storeMethods = internalMethods({
  async getStore() {
    const response = await this.bot.sendAndWaitForResponse(getStoreFunction(), 'g-', true)
    if (response) {
      return parseStore(response)
    }
    return null
  },
  async getSellerCenter() {
    const response = await this.bot.sendAndWaitForResponse(getSellerCenterFunction(), 'g+', true)
    if (response) {
      return parseSellerCenter(response)
    }
    return null
  },
  async addToCart(itemId) {
    const response = await this.bot.sendAndWaitForResponse(addToCartFunction(itemId), 'gc', true)
    return response === 'gc'
  },
  async removeFromCart(itemId) {
    const response = await this.bot.sendAndWaitForResponse(
      removeFromCartFunction(itemId),
      'gc',
      true,
    )
    return response === 'gc'
  },
  async getPendingPaymentOrders() {
    return this.bot.sendAndWaitForResponse(getPendingPaymentOrdersFunction(), 'gu0', true)
  },
  async getPendingReceiptOrders() {
    return this.bot.sendAndWaitForResponse(getPendingReceiptOrdersFunction(), 'gu1', true)
  },
  async getPendingConfirmationOrders() {
    return this.bot.sendAndWaitForResponse(getPendingConfirmationOrdersFunction(), 'gu2', true)
  },
  async getPendingReviewOrders() {
    return this.bot.sendAndWaitForResponse(getPendingReviewOrdersFunction(), 'gu3', true)
  },
  async getCompletedOrders() {
    return this.bot.sendAndWaitForResponse(getCompletedOrdersFunction(), 'gu4', true)
  },
  async getAfterSaleOrders() {
    return this.bot.sendAndWaitForResponse(getAfterSaleOrdersFunction(), 'gu5', true)
  },
  async getFavorites() {
    return this.bot.sendAndWaitForResponse(getFavoritesFunction(), 'g&', true)
  },
  async getFollowedStores() {
    return this.bot.sendAndWaitForResponse(getFollowedStoresFunction(), 'g@', true)
  },
})
