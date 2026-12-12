// lib/axios.ts
import axios from 'axios';

const axiosInstance = axios.create({
  baseURL: `${process.env.NEXT_PUBLIC_API_URL}/api/`,
  withCredentials: true, // needed for httpOnly cookies
});

axiosInstance.interceptors.response.use(
  (response) => response, // just return successful responses
  async (error) => {
    const originalRequest = error.config

    if (error.response?.status === 401 && !originalRequest._retry) {
      originalRequest._retry = true

      try {
        // call your refresh token endpoint
        const refreshRes = await axiosInstance.post("/api/auth/token/refresh/")
        const newToken = refreshRes.data.access_token

        // update token in axios headers
        axiosInstance.defaults.headers.common["Authorization"] = `Bearer ${newToken}`
        originalRequest.headers["Authorization"] = `Bearer ${newToken}`

        // retry the original request
        return axiosInstance(originalRequest)
      } catch (refreshError) {
        // refresh failed → force logout or show login
        return Promise.reject(refreshError)
      }
    }

    return Promise.reject(error)
  }
)


let isRefreshing = false;
let failedQueue: any[] = [];

const processQueue = (error: any, token: string | null = null) => {
  failedQueue.forEach(prom => {
    if (error) {
      prom.reject(error);
    } else {
      prom.resolve(token);
    }
  });
  failedQueue = [];
};

axiosInstance.interceptors.response.use(
  response => response,
  async error => {
    const originalRequest = error.config;

    if (
      error.response?.status === 401 &&
      !originalRequest._retry &&
      error.response.data?.code === 'token_not_valid'
    ) {
      if (isRefreshing) {
        return new Promise((resolve, reject) => {
          failedQueue.push({ resolve, reject });
        })
          .then(() => axiosInstance(originalRequest))
          .catch(err => Promise.reject(err));
      }

      originalRequest._retry = true;
      isRefreshing = true;

      try {
        await axios.post(
          `${process.env.NEXT_PUBLIC_API_BASE_URL}/auth/token/refresh/`,
          {}, // no body needed if using cookie-based refresh tokens
          { withCredentials: true }
        );

        processQueue(null);
        return axiosInstance(originalRequest);
      } catch (refreshError) {
        processQueue(refreshError, null);
        return Promise.reject(refreshError);
      } finally {
        isRefreshing = false;
      }
    }

    return Promise.reject(error);
  }
);

export default axiosInstance;
