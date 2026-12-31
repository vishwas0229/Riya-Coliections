/**
 * API utility functions for Riya Collections Frontend
 * Handles all HTTP requests to the backend API
 */

class ApiClient {
  constructor() {
    this.baseURL = API_CONFIG.BASE_URL;
    this.timeout = API_CONFIG.TIMEOUT;
    this.defaultHeaders = { ...API_CONFIG.HEADERS };
    this.requestQueue = new Map();
    this.retryAttempts = new Map();
    this.maxRetries = 3;
    this.retryDelay = 1000;
  }

  /**
   * Get authentication token from storage
   * @returns {string|null} Auth token
   */
  getAuthToken() {
    return CONFIG_UTILS.getStorageItem(APP_CONFIG.STORAGE_KEYS.AUTH_TOKEN);
  }

  /**
   * Set authentication token
   * @param {string} token - JWT token
   */
  setAuthToken(token) {
    CONFIG_UTILS.setStorageItem(APP_CONFIG.STORAGE_KEYS.AUTH_TOKEN, token);
  }

  /**
   * Remove authentication token
   */
  removeAuthToken() {
    CONFIG_UTILS.removeStorageItem(APP_CONFIG.STORAGE_KEYS.AUTH_TOKEN);
  }

  /**
   * Get request headers with authentication
   * @param {Object} additionalHeaders - Additional headers
   * @returns {Object} Headers object
   */
  getHeaders(additionalHeaders = {}) {
    const headers = { ...this.defaultHeaders, ...additionalHeaders };
    
    const token = this.getAuthToken();
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
    
    return headers;
  }

  /**
   * Handle API response
   * @param {Response} response - Fetch response
   * @returns {Promise<Object>} Parsed response data
   */
  async handleResponse(response) {
    const contentType = response.headers.get('content-type');
    
    let data;
    if (contentType && contentType.includes('application/json')) {
      data = await response.json();
    } else {
      data = { message: await response.text() };
    }

    if (!response.ok) {
      // Handle different error status codes
      switch (response.status) {
        case 401:
          this.removeAuthToken();
          CONFIG_UTILS.removeStorageItem(APP_CONFIG.STORAGE_KEYS.USER_DATA);
          CONFIG_UTILS.removeStorageItem('refresh_token');
          document.dispatchEvent(new Event('sessionExpired'));
          throw Object.assign(new Error(ERROR_MESSAGES.AUTHENTICATION), { status: 401 });
        case 403:
          throw Object.assign(new Error(data.message || ERROR_MESSAGES.AUTHORIZATION), {status:403});
        case 404:
          throw new Error(ERROR_MESSAGES.NOT_FOUND);
        case 408:
          throw new Error(ERROR_MESSAGES.TIMEOUT);
        case 500:
          throw new Error(ERROR_MESSAGES.SERVER);
        default:
          throw Object.assign(new Error(data.message || ERROR_MESSAGES.GENERIC), {status:response.status});
      }
    }

    return data;
  }

  /**
   * Make HTTP request
   * @param {string} endpoint - API endpoint
   * @param {Object} options - Request options
   * @returns {Promise<Object>} Response data
   */
  async request(endpoint, options = {}) {
    const requestId = this.generateRequestId();
    const url = `${this.baseURL}${endpoint}`;
    
    const config = {
      method: 'GET',
      headers: this.getHeaders(options.headers),
      ...options
    };

    // Track request for loading management
    if (window.LoadingManager && !options.skipLoading) {
      LoadingManager.trackRequest(requestId);
    }

    // Add timeout
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), this.timeout);
    config.signal = controller.signal;

    try {
      const response = await fetch(url, config);
      clearTimeout(timeoutId);
      
      const result = await this.handleResponse(response);
      
      // Untrack request
      if (window.LoadingManager && !options.skipLoading) {
        LoadingManager.untrackRequest(requestId);
      }
      
      return result;
      
    } catch (error) {
      clearTimeout(timeoutId);
      
      // Untrack request
      if (window.LoadingManager && !options.skipLoading) {
        LoadingManager.untrackRequest(requestId);
      }
      
      if (error.name === 'AbortError') {
        throw new Error(ERROR_MESSAGES.TIMEOUT);
      }
      
      if (error.message === 'Failed to fetch') {
        throw new Error(ERROR_MESSAGES.NETWORK);
      }
      
      // Handle retry logic
      if (this.shouldRetry(error, options)) {
        return this.retryRequest(endpoint, options, requestId);
      }
      
      // Handle error with error handler
      if (window.ErrorHandler && !options.skipErrorHandling) {
        ErrorHandler.handleApiError(error, {
          context: {
            endpoint,
            method: config.method,
            requestId
          }
        });
      }
      
      throw error;
    }
  }

  /**
   * Generate unique request ID
   * @returns {string} Request ID
   */
  generateRequestId() {
    return `req_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  }

  /**
   * Check if request should be retried
   * @param {Error} error - Request error
   * @param {Object} options - Request options
   * @returns {boolean} Should retry
   */
  shouldRetry(error, options) {
    if (options.noRetry || options.method !== 'GET') return false;
    
    // Don't retry authentication errors
    if (error.status === 401 || error.status === 403) return false;
    
    // Don't retry client errors (4xx except 408, 429)
    if (error.status >= 400 && error.status < 500 && 
        error.status !== 408 && error.status !== 429) {
      return false;
    }
    
    // Retry network errors, timeouts, and server errors
    return error.message.includes('Network') || 
           error.message.includes('timeout') ||
           error.status >= 500 ||
           error.status === 408 ||
           error.status === 429;
  }

  /**
   * Retry failed request
   * @param {string} endpoint - API endpoint
   * @param {Object} options - Request options
   * @param {string} requestId - Original request ID
   * @returns {Promise<Object>} Response data
   */
  async retryRequest(endpoint, options, requestId) {
    const retryKey = `${endpoint}_${JSON.stringify(options)}`;
    const currentAttempts = this.retryAttempts.get(retryKey) || 0;
    
    if (currentAttempts >= this.maxRetries) {
      this.retryAttempts.delete(retryKey);
      throw new Error('Maximum retry attempts exceeded');
    }
    
    // Increment retry count
    this.retryAttempts.set(retryKey, currentAttempts + 1);
    
    // Calculate delay with exponential backoff
    const delay = this.retryDelay * Math.pow(2, currentAttempts);
    
    // Wait before retry
    await new Promise(resolve => setTimeout(resolve, delay));
    
    try {
      const result = await this.request(endpoint, { ...options, skipLoading: true });
      this.retryAttempts.delete(retryKey);
      return result;
    } catch (error) {
      // If this was the last retry, clean up
      if (currentAttempts + 1 >= this.maxRetries) {
        this.retryAttempts.delete(retryKey);
      }
      throw error;
    }
  }

  /**
   * GET request
   * @param {string} endpoint - API endpoint
   * @param {Object} params - Query parameters
   * @param {Object} options - Request options
   * @returns {Promise<Object>} Response data
   */
  async get(endpoint, params = {}, options = {}) {
    const url = new URL(endpoint, window.location.origin);
    
    // Add query parameters
    Object.keys(params).forEach(key => {
      if (params[key] !== undefined && params[key] !== null) {
        url.searchParams.append(key, params[key]);
      }
    });

    return this.request(url.pathname + url.search, {
      method: 'GET',
      ...options
    });
  }

  /**
   * POST request
   * @param {string} endpoint - API endpoint
   * @param {Object} data - Request body data
   * @param {Object} options - Request options
   * @returns {Promise<Object>} Response data
   */
  async post(endpoint, data = {}, options = {}) {
    return this.request(endpoint, {
      method: 'POST',
      body: JSON.stringify(data),
      ...options
    });
  }

  /**
   * PUT request
   * @param {string} endpoint - API endpoint
   * @param {Object} data - Request body data
   * @param {Object} options - Request options
   * @returns {Promise<Object>} Response data
   */
  async put(endpoint, data = {}, options = {}) {
    return this.request(endpoint, {
      method: 'PUT',
      body: JSON.stringify(data),
      ...options
    });
  }

  /**
   * PATCH request
   * @param {string} endpoint - API endpoint
   * @param {Object} data - Request body data
   * @param {Object} options - Request options
   * @returns {Promise<Object>} Response data
   */
  async patch(endpoint, data = {}, options = {}) {
    return this.request(endpoint, {
      method: 'PATCH',
      body: JSON.stringify(data),
      ...options
    });
  }

  /**
   * DELETE request
   * @param {string} endpoint - API endpoint
   * @param {Object} options - Request options
   * @returns {Promise<Object>} Response data
   */
  async delete(endpoint, options = {}) {
    return this.request(endpoint, {
      method: 'DELETE',
      ...options
    });
  }

  /**
   * Upload file
   * @param {string} endpoint - API endpoint
   * @param {FormData} formData - Form data with file
   * @param {Object} options - Request options
   * @returns {Promise<Object>} Response data
   */
  async upload(endpoint, formData, options = {}) {
    const headers = this.getHeaders();
    // Remove Content-Type header to let browser set it with boundary
    delete headers['Content-Type'];

    return this.request(endpoint, {
      method: 'POST',
      headers,
      body: formData,
      ...options
    });
  }
}

// Create API client instance
const api = new ApiClient();

// Discard carts written by older guest sessions. Only the signed-in account owns a cart.
CONFIG_UTILS.removeStorageItem(APP_CONFIG.STORAGE_KEYS.CART_DATA);

function requireCartLogin() {
  if (api.getAuthToken()) return true;
  const back = location.pathname + location.search + location.hash;
  const login = '/pages/login.html?redirect=' + encodeURIComponent(back) + '&reason=cart';
  if (/\/(cart|checkout)\.html$/.test(location.pathname)) location.replace(login);
  else location.assign(login);
  return false;
}

async function cartRequest(request) {
  if (!requireCartLogin()) throw new Error('Sign in to use your cart.');
  try {
    const response = await request();
    if (response.success) {
      document.dispatchEvent(new CustomEvent('cartCount', { detail: response.data.count }));
    }
    return response;
  } catch (error) {
    if (error.status === 401) requireCartLogin();
    throw error;
  }
}

// Keep the API response envelope intact and adapt only fields used by the views.
function viewFields(record) {
  const result = { ...record };
  for (const [key, value] of Object.entries(record)) {
    result[key.replace(/_([a-z])/g, (_, c) => c.toUpperCase())] = value;
  }
  return result;
}

function productView(row) {
  const product = viewFields(row);
  if (row.related_products) product.relatedProducts = row.related_products.map(productView);
  product.images = (row.images || []).map(image => ({...viewFields(image), url: image.image_url || image.url}));
  product.primaryImage = row.primary_image?.url || product.images[0]?.url || APP_CONFIG.IMAGES.PLACEHOLDER;
  product.category = row.category_id ? {id: row.category_id, name: row.category_name} : null;
  return product;
}

function productList(response) {
  const products = response.data.map(productView);
  const pagination = viewFields(response.pagination || {current_page:1, total_pages:1, total:products.length});
  pagination.totalItems = pagination.total;
  pagination.itemsPerPage = pagination.perPage ?? products.length;
  pagination.hasPrevPage = pagination.currentPage > 1;
  pagination.hasNextPage = pagination.currentPage < pagination.totalPages;
  return {...response, data: {products, pagination, brands: [...new Set(products.map(p=>p.brand).filter(Boolean))]}};
}

function accountResponse(response) {
  if (response.data.user) response.data.user = viewFields(response.data.user);
  return response;
}

// API Service Functions
const ApiService = {
  // Products API
  products: {
    /**
     * Get all products with filters
     * @param {Object} filters - Filter parameters
     * @returns {Promise<Object>} Products data
     */
    async getAll(filters = {}) {
      const {category, limit, minPrice, maxPrice, inStock, outOfStock, brands, ...params} = filters;
      const result = await api.get(API_CONFIG.ENDPOINTS.PRODUCTS, {
        ...params, sort:params.sort === 'newest' ? 'created_desc' : params.sort?.replace('-', '_'),
        category_id:category ?? params.category_id, per_page:limit ?? params.per_page,
        min_price:minPrice, max_price:maxPrice, in_stock:inStock, out_of_stock:outOfStock, brand:brands
      });
      return productList(result);
    },

    async featured() {
      return productList(await api.get('/products/featured'));
    },

    /**
     * Get product by ID
     * @param {number} id - Product ID
     * @param {Object} options - Additional options
     * @returns {Promise<Object>} Product data
     */
    async getById(id, options = {}) {
      const endpoint = API_CONFIG.ENDPOINTS.PRODUCT_DETAIL.replace(':id', id);
      const response = await api.get(endpoint, options);
      return {...response, data:{product:productView(response.data)}};
    },

    /**
     * Get product images
     * @param {number} id - Product ID
     * @returns {Promise<Object>} Product images
     */
    async getImages(id) {
      const endpoint = API_CONFIG.ENDPOINTS.PRODUCT_IMAGES.replace(':id', id);
      return api.get(endpoint);
    },

    /**
     * Search products
     * @param {string} query - Search query
     * @param {Object} filters - Additional filters
     * @returns {Promise<Object>} Search results
     */
    async search(query, filters = {}) {
      return ApiService.products.getAll({
        search: query,
        ...filters
      });
    }
  },

  // Categories API
  categories: {
    /**
     * Get all categories
     * @returns {Promise<Object>} Categories data
     */
    async getAll() {
      const res = await api.get(API_CONFIG.ENDPOINTS.CATEGORIES);
      return {...res, data: {categories:res.data.map(viewFields)}};
    }
  },

  // Authentication API
  auth: {
    /**
     * User login
     * @param {Object} credentials - Login credentials
     * @returns {Promise<Object>} Auth response
     */
    async login(credentials) {
      const response = await api.post(API_CONFIG.ENDPOINTS.AUTH.LOGIN, credentials);
      
      if (response.success && response.data.tokens?.access_token) {
        api.setAuthToken(response.data.tokens?.access_token);
        CONFIG_UTILS.setStorageItem(APP_CONFIG.STORAGE_KEYS.USER_DATA, response.data.user);
      }
      
      return response;
    },

    /**
     * Admin login
     * @param {Object} credentials - Admin login credentials
     * @returns {Promise<Object>} Auth response
     */
    async adminLogin(credentials) {
      const response = await api.post(API_CONFIG.ENDPOINTS.AUTH.ADMIN_LOGIN, credentials);
      
      if (response.success && response.data.tokens) {
        api.setAuthToken(response.data.tokens.access_token);
        CONFIG_UTILS.setStorageItem('admin_user_data', response.data.user);
      }
      
      return response;
    },

    /**
     * User registration
     * @param {Object} userData - Registration data
     * @returns {Promise<Object>} Auth response
     */
    async register(userData) {
      const response = await api.post(API_CONFIG.ENDPOINTS.AUTH.REGISTER, userData);
      
      if (response.success && response.data.tokens?.access_token) {
        api.setAuthToken(response.data.tokens?.access_token);
        CONFIG_UTILS.setStorageItem(APP_CONFIG.STORAGE_KEYS.USER_DATA, response.data.user);
      }
      
      return response;
    },

    /**
     * User logout
     * @returns {Promise<Object>} Logout response
     */
    async logout() {
      try {
        const response = await api.post(API_CONFIG.ENDPOINTS.AUTH.LOGOUT, {refresh_token:CONFIG_UTILS.getStorageItem('refresh_token')});
        return response;
      } finally {
        // Clear local data regardless of API response
        api.removeAuthToken();
        CONFIG_UTILS.removeStorageItem("refresh_token");
        CONFIG_UTILS.removeStorageItem(APP_CONFIG.STORAGE_KEYS.USER_DATA);
        CONFIG_UTILS.removeStorageItem(APP_CONFIG.STORAGE_KEYS.CART_DATA);
      }
    },

    /**
     * Get user profile
     * @returns {Promise<Object>} Profile data
     */
    async getProfile() {
      return accountResponse(await api.get(API_CONFIG.ENDPOINTS.AUTH.PROFILE));
    },

    /**
     * Update user profile
     * @param {Object} profileData - Profile update data
     * @returns {Promise<Object>} Update response
     */
    async updateProfile(profileData) {
      const response = accountResponse(await api.put(API_CONFIG.ENDPOINTS.AUTH.PROFILE, {
        first_name:profileData.firstName ?? profileData.first_name,
        last_name:profileData.lastName ?? profileData.last_name, phone:profileData.phone
      }));
      
      if (response.success && response.data.user) {
        CONFIG_UTILS.setStorageItem(APP_CONFIG.STORAGE_KEYS.USER_DATA, response.data.user);
      }
      
      return response;
    }
  },

  // Admin API
  admin: {
    /**
     * Get admin dashboard data
     * @returns {Promise<Object>} Dashboard data
     */
    async getDashboard() {
      return api.get(API_CONFIG.ENDPOINTS.ADMIN.DASHBOARD);
    },

    /**
     * Get order statistics
     * @param {Object} params - Query parameters
     * @returns {Promise<Object>} Order stats
     */
    async getOrderStats(params = {}) {
      return api.get(API_CONFIG.ENDPOINTS.ADMIN.STATS_ORDERS, params);
    },

    /**
     * Get product statistics
     * @returns {Promise<Object>} Product stats
     */
    async getProductStats() {
      return api.get(API_CONFIG.ENDPOINTS.ADMIN.STATS_PRODUCTS);
    },

    // Product Management
    products: {
      /**
       * Get all products (admin view)
       * @param {Object} filters - Filter parameters
       * @returns {Promise<Object>} Products data
       */
      async getAll(filters = {}) {
        return api.get(API_CONFIG.ENDPOINTS.ADMIN.PRODUCTS, filters);
      },

      /**
       * Get product by ID (admin view)
       * @param {number} id - Product ID
       * @returns {Promise<Object>} Product data
       */
      async getById(id) {
        const endpoint = API_CONFIG.ENDPOINTS.ADMIN.PRODUCT_DETAIL.replace(':id', id);
        return api.get(endpoint);
      },

      /**
       * Create new product
       * @param {Object} productData - Product data
       * @returns {Promise<Object>} Create response
       */
      async create(productData) {
        return api.post(API_CONFIG.ENDPOINTS.ADMIN.PRODUCT_CREATE, productData);
      },

      /**
       * Update product
       * @param {number} id - Product ID
       * @param {Object} productData - Updated product data
       * @returns {Promise<Object>} Update response
       */
      async update(id, productData) {
        const endpoint = API_CONFIG.ENDPOINTS.ADMIN.PRODUCT_UPDATE.replace(':id', id);
        return api.put(endpoint, productData);
      },

      /**
       * Delete product
       * @param {number} id - Product ID
       * @returns {Promise<Object>} Delete response
       */
      async delete(id) {
        const endpoint = API_CONFIG.ENDPOINTS.ADMIN.PRODUCT_DELETE.replace(':id', id);
        return api.delete(endpoint);
      },

      /**
       * Upload product images
       * @param {number} id - Product ID
       * @param {FormData} formData - Image form data
       * @returns {Promise<Object>} Upload response
       */
      async uploadImages(id, formData) {
        const endpoint = API_CONFIG.ENDPOINTS.ADMIN.PRODUCT_IMAGES.replace(':id', id);
        return api.upload(endpoint, formData);
      },

      /**
       * Get product images
       * @param {number} id - Product ID
       * @returns {Promise<Object>} Images data
       */
      async getImages(id) {
        const endpoint = API_CONFIG.ENDPOINTS.ADMIN.PRODUCT_IMAGES.replace(':id', id);
        return api.get(endpoint);
      },

      /**
       * Update product image
       * @param {number} productId - Product ID
       * @param {number} imageId - Image ID
       * @param {Object} imageData - Image update data
       * @returns {Promise<Object>} Update response
       */
      async updateImage(productId, imageId, imageData) {
        const endpoint = API_CONFIG.ENDPOINTS.ADMIN.PRODUCT_IMAGE_UPDATE
          .replace(':productId', productId)
          .replace(':imageId', imageId);
        return api.put(endpoint, imageData);
      },

      /**
       * Delete product image
       * @param {number} productId - Product ID
       * @param {number} imageId - Image ID
       * @returns {Promise<Object>} Delete response
       */
      async deleteImage(productId, imageId) {
        const endpoint = API_CONFIG.ENDPOINTS.ADMIN.PRODUCT_IMAGE_DELETE
          .replace(':productId', productId)
          .replace(':imageId', imageId);
        return api.delete(endpoint);
      }
    },

    // Category Management
    categories: {
      /**
       * Get all categories (admin view)
       * @returns {Promise<Object>} Categories data
       */
      async getAll() {
        return api.get(API_CONFIG.ENDPOINTS.ADMIN.CATEGORIES);
      },

      /**
       * Create new category
       * @param {Object} categoryData - Category data
       * @returns {Promise<Object>} Create response
       */
      async create(categoryData) {
        return api.post(API_CONFIG.ENDPOINTS.ADMIN.CATEGORY_CREATE, categoryData);
      },

      /**
       * Update category
       * @param {number} id - Category ID
       * @param {Object} categoryData - Updated category data
       * @returns {Promise<Object>} Update response
       */
      async update(id, categoryData) {
        const endpoint = API_CONFIG.ENDPOINTS.ADMIN.CATEGORY_UPDATE.replace(':id', id);
        return api.put(endpoint, categoryData);
      },

      /**
       * Delete category
       * @param {number} id - Category ID
       * @returns {Promise<Object>} Delete response
       */
      async delete(id) {
        const endpoint = API_CONFIG.ENDPOINTS.ADMIN.CATEGORY_DELETE.replace(':id', id);
        return api.delete(endpoint);
      }
    }
  },

  // Cart API
  cart: {
    /**
     * Get cart contents
     * @returns {Promise<Object>} Cart data
     */
    async get() {
      return cartRequest(() => api.get(API_CONFIG.ENDPOINTS.CART.GET));
    },

    /**
     * Add item to cart
     * @param {Object} item - Cart item data
     * @returns {Promise<Object>} Add response
     */
    async add(item) {
      return cartRequest(() => api.post(API_CONFIG.ENDPOINTS.CART.ADD, item));
    },

    /**
     * Update cart item
     * @param {Object} item - Updated item data
     * @returns {Promise<Object>} Update response
     */
    async update(item) {
      return cartRequest(() => api.put(API_CONFIG.ENDPOINTS.CART.UPDATE, item));
    },

    /**
     * Remove item from cart
     * @param {number} itemId - Item ID to remove
     * @returns {Promise<Object>} Remove response
     */
    async remove(itemId) {
      return cartRequest(() => api.delete(`${API_CONFIG.ENDPOINTS.CART.REMOVE}/${itemId}`));
    },

    /**
     * Clear entire cart
     * @returns {Promise<Object>} Clear response
     */
    async clear() {
      return cartRequest(() => api.delete(API_CONFIG.ENDPOINTS.CART.CLEAR));
    }
  },

  // Orders API
  orders: {
    /**
     * Create new order
     * @param {Object} orderData - Order data
     * @returns {Promise<Object>} Order response
     */
    async create(orderData) {
      return api.post(API_CONFIG.ENDPOINTS.ORDERS.CREATE, orderData);
    },

    /**
     * Get user orders
     * @param {Object} filters - Filter parameters
     * @returns {Promise<Object>} Orders data
     */
    async getAll(filters = {}) {
      const {limit, ...params} = filters;
      return api.get(API_CONFIG.ENDPOINTS.ORDERS.LIST, {...params, per_page:limit ?? params.per_page});
    },

    /**
     * Get order by ID
     * @param {number} id - Order ID
     * @returns {Promise<Object>} Order data
     */
    async getById(id) {
      const endpoint = API_CONFIG.ENDPOINTS.ORDERS.DETAIL.replace(':id', id);
      return api.get(endpoint);
    }
  },

  // Addresses API
  addresses: {
    /**
     * Get user addresses
     * @returns {Promise<Object>} Addresses data
     */
    async getAll() {
      const response = await api.get(API_CONFIG.ENDPOINTS.ADDRESSES.LIST);
      response.data.addresses = response.data.addresses.map(viewFields);
      return response;
    },

    /**
     * Create new address
     * @param {Object} addressData - Address data
     * @returns {Promise<Object>} Address response
     */
    async create(addressData) {
      const response = await api.post(API_CONFIG.ENDPOINTS.ADDRESSES.CREATE, addressData);
      response.data.address = viewFields(response.data.address);
      return response;
    },

    /**
     * Update address
     * @param {number} id - Address ID
     * @param {Object} addressData - Updated address data
     * @returns {Promise<Object>} Update response
     */
    async update(id, addressData) {
      const endpoint = API_CONFIG.ENDPOINTS.ADDRESSES.UPDATE.replace(':id', id);
      return api.put(endpoint, addressData);
    },

    /**
     * Delete address
     * @param {number} id - Address ID
     * @returns {Promise<Object>} Delete response
     */
    async delete(id) {
      const endpoint = API_CONFIG.ENDPOINTS.ADDRESSES.DELETE.replace(':id', id);
      return api.delete(endpoint);
    }
  },

  // Payments API
  payments: {
    /**
     * Process COD payment
     * @param {Object} orderData - Order data
     * @returns {Promise<Object>} COD response
     */
    async processCOD(orderData) {
      return api.post(API_CONFIG.ENDPOINTS.PAYMENTS.COD, orderData);
    }
  }
};

// Export API service
window.ApiService = ApiService;
window.api = api;

// Helper function to check if user is authenticated
window.isAuthenticated = () => {
  return !!api.getAuthToken();
};

// Helper function to get current user data
window.getCurrentUser = () => {
  return CONFIG_UTILS.getStorageItem(APP_CONFIG.STORAGE_KEYS.USER_DATA);
};

// Browser-local product IDs only. Switching accounts switches the list.
const Wishlist = {
  key() {
    const id = getCurrentUser()?.id;
    return isAuthenticated() && id ? 'riya_wishlist_' + id : null;
  },
  ids() {
    try {
      const ids = this.key() && JSON.parse(localStorage.getItem(this.key()));
      return Array.isArray(ids) ? ids.filter(Number.isSafeInteger) : [];
    } catch { return []; }
  },
  renderButton(id, button) {
    const active = this.ids().includes(Number(id));
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
    button.setAttribute('aria-label', active ? 'Remove from wishlist' : 'Save to wishlist');
    const icon = button.querySelector('i');
    if (icon) icon.className = active ? 'ri-heart-fill' : 'ri-heart-line';
  },
  toggle(id, button) {
    if (!this.key()) return window.NotificationManager.show('Sign in to save products', 'warning');
    const ids = this.ids();
    const number = Number(id);
    const remove = ids.includes(number);
    try {
      localStorage.setItem(this.key(), JSON.stringify(remove ? ids.filter(x => x !== number) : [...ids,number]));
      this.renderButton(id, button);
      window.NotificationManager.show(remove ? 'Removed from wishlist' : 'Saved in this browser', 'success');
    } catch {
      window.NotificationManager.show('Could not save wishlist in this browser', 'error');
    }
  }
};
