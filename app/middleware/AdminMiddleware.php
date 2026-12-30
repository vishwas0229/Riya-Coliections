<?php
/**
 * Admin Middleware
 * 
 * This middleware ensures that only authenticated admin users can access
 * admin-only endpoints. It checks for valid authentication and admin role.
 * 
 * Requirements: 11.2, 17.1
 */

require_once __DIR__ . '/../services/AuthService.php';
require_once __DIR__ . '/../utils/Response.php';
require_once __DIR__ . '/../utils/Logger.php';

/**
 * Admin Middleware Class
 */
class AdminMiddleware {
    /**
     * Handle admin authorization
     */
    public static function handle($request = null) {
        return self::authenticate();
    }

    public static function authenticate() {
        require_once __DIR__ . '/AuthMiddleware.php';
        $user = AuthMiddleware::authenticate();
        if ($user['role'] !== 'admin') {
            Response::forbidden('Admin access required');
            exit;
        }
        $GLOBALS['admin_user'] = (object)$user;
        return $user;
    }

    private static function getClientIP() {
        $headers = [
            'HTTP_CF_CONNECTING_IP',
            'HTTP_CLIENT_IP',
            'HTTP_X_FORWARDED_FOR',
            'HTTP_X_FORWARDED',
            'HTTP_X_CLUSTER_CLIENT_IP',
            'HTTP_FORWARDED_FOR',
            'HTTP_FORWARDED',
            'REMOTE_ADDR'
        ];
        
        foreach ($headers as $header) {
            if (!empty($_SERVER[$header])) {
                $ips = explode(',', $_SERVER[$header]);
                $ip = trim($ips[0]);
                
                if (filter_var($ip, FILTER_VALIDATE_IP)) {
                    return $ip;
                }
            }
        }
        
        return $_SERVER['REMOTE_ADDR'] ?? '0.0.0.0';
    }
    
    /**
     * Check if current user is admin
     */
    public static function isAdmin() {
        return isset($GLOBALS['admin_user']) && 
               isset($GLOBALS['admin_user']->role) && 
               $GLOBALS['admin_user']->role === 'admin';
    }
    
    /**
     * Get current admin user
     */
    public static function getAdminUser() {
        return $GLOBALS['admin_user'] ?? null;
    }
    
    /**
     * Check admin permissions for specific action
     */
    public static function checkPermission($permission) {
        $adminUser = self::getAdminUser();
        
        if (!$adminUser) {
            return false;
        }
        
        // Check if admin has specific permission
        $permissions = $adminUser->permissions ?? [];
        
        // Super admin has all permissions
        if (in_array('super_admin', $permissions)) {
            return true;
        }
        
        // Check specific permission
        return in_array($permission, $permissions);
    }
    
    /**
     * Require specific permission
     */
    public static function requirePermission($permission) {
        if (!self::checkPermission($permission)) {
            Logger::security('Admin permission denied', [
                'admin_id' => self::getAdminUser()->user_id ?? 'unknown',
                'required_permission' => $permission,
                'uri' => $_SERVER['REQUEST_URI'] ?? ''
            ]);
            
            Response::forbidden('Insufficient permissions');
            return;
        }
    }
}